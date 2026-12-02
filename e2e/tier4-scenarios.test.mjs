import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import {
  SANDBOX_SECRET,
  apiJson,
  buildWebhookPayload,
  createAddressForUser,
  createSellerProduct,
  loginAccount,
  loginSeeded,
  registerUniqueUser,
  sendSignedWebhook,
  signHmacSha256Hex,
  uniqueSuffix,
} from './helpers.mjs';

describe('Tier 4 — Real-World End-to-End Application Scenarios', () => {
  let adminAuth;
  let seller1Auth;
  let seller2Auth;

  before(async () => {
    [adminAuth, seller1Auth, seller2Auth] = await Promise.all([
      loginSeeded('admin'),
      loginSeeded('seller1'),
      loginSeeded('seller2'),
    ]);
  });

  it('Journey 1: Buyer register -> login -> address -> cart -> checkout -> HMAC webhook -> invoice -> delivered -> verified review', async () => {
    // 1. Register & Login
    const reg = await registerUniqueUser({ role: 'BUYER', prefix: 't4j1' });
    const login = await loginAccount(reg.email, reg.password);
    const token = login.token;

    // 2. Create Shipping Address
    const addr = await createAddressForUser(token, {
      fullName: 'Journey One Buyer',
      city: 'Hyderabad',
      state: 'Telangana',
      pincode: '500081',
    });

    // 3. Browse Catalog & Add to Cart
    const prod = await createSellerProduct(seller1Auth.token, {
      title: `Journey1 Flagship Phone ${uniqueSuffix('j1')}`,
      price: 24999,
      originalPrice: 29999,
      stock: 10,
    });
    const browse = await apiJson(`/api/products/${prod.id}`);
    assert.equal(browse.status, 200);
    assert.equal(browse.data.inStock, true);

    const cartRes = await apiJson('/api/cart/items', {
      method: 'POST',
      token,
      body: { productId: prod.id, quantity: 1 },
    });
    assert.equal(cartRes.status, 200);
    assert.equal(Number(cartRes.data.finalTotal), 24999);

    // 4. Checkout with Idempotency-Key
    const order = (
      await apiJson('/api/orders', {
        method: 'POST',
        token,
        headers: { 'Idempotency-Key': uniqueSuffix('j1ord') },
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      })
    ).data;
    assert.equal(order.orderStatus, 'PLACED');
    assert.equal(order.paymentStatus, 'PENDING');

    // 5. Razorpay HMAC Webhook Capture (exact paise amount)
    const whPayload = buildWebhookPayload({
      event: 'payment.captured',
      orderId: order.id,
      amountPaise: Math.round(Number(order.finalAmount) * 100),
    });
    const whRes = await sendSignedWebhook(whPayload);
    assert.equal(whRes.status, 200);

    const paidOrder = (await apiJson(`/api/orders/${order.id}`, { token })).data;
    assert.equal(paidOrder.paymentStatus, 'PAID');
    assert.equal(paidOrder.orderStatus, 'CONFIRMED');

    // 6. Retrieve Formal Invoice
    const invRes = await apiJson(`/api/orders/${order.id}/invoice`, { token });
    assert.equal(invRes.status, 200);
    assert.equal(invRes.data.orderNumber, order.orderNumber);
    assert.equal(Number(invRes.data.finalAmount), Number(order.finalAmount));

    // 7. Seller fulfills to DELIVERED
    for (const status of ['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
      const stRes = await apiJson(`/api/orders/${order.id}/status`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { status, note: `J1 ${status}` },
      });
      assert.equal(stRes.status, 200);
    }

    // 8. Buyer posts verified review & reads notifications
    const reviewRes = await apiJson(`/api/products/${prod.id}/reviews`, {
      method: 'POST',
      token,
      body: { rating: 5, title: 'Seamless Journey', comment: 'Arrived fast and verified' },
    });
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.data.verifiedPurchase, true);

    const readAll = await apiJson('/api/notifications/read-all', { method: 'PUT', token });
    assert.equal(readAll.status, 200);
    const unread = (await apiJson('/api/notifications/unread-count', { token })).data;
    assert.equal(unread.unreadCount, 0);
  });

  it('Journey 2: Payment failure preserves stock and retry payment succeeds cleanly', async () => {
    const buyer = await registerUniqueUser({ role: 'BUYER', prefix: 't4j2' });
    const addr = await createAddressForUser(buyer.token);
    const prod = await createSellerProduct(seller1Auth.token, { price: 1800, stock: 5 });

    // Attempt 1: Checkout -> stock drops 5 -> 3 -> payment.failed restores stock 3 -> 5
    await apiJson('/api/cart/items', { method: 'POST', token: buyer.token, body: { productId: prod.id, quantity: 2 } });
    const failedOrder = (
      await apiJson('/api/orders', {
        method: 'POST',
        token: buyer.token,
        body: { addressId: addr.id, paymentMethod: 'CARD' },
      })
    ).data;
    assert.equal((await apiJson(`/api/products/${prod.id}`)).data.stock, 3);

    const failWh = buildWebhookPayload({
      event: 'payment.failed',
      orderId: failedOrder.id,
      amountPaise: Math.round(Number(failedOrder.finalAmount) * 100),
    });
    assert.equal((await sendSignedWebhook(failWh)).status, 200);

    const cancelledOrder = (await apiJson(`/api/orders/${failedOrder.id}`, { token: buyer.token })).data;
    assert.equal(cancelledOrder.orderStatus, 'CANCELLED');
    assert.equal(cancelledOrder.paymentStatus, 'FAILED');
    assert.equal((await apiJson(`/api/products/${prod.id}`)).data.stock, 5, 'Stock must be preserved after payment failure');

    // Attempt 2: Retry checkout -> create-intent -> HMAC verify succeeds
    await apiJson('/api/cart/items', { method: 'POST', token: buyer.token, body: { productId: prod.id, quantity: 2 } });
    const retryOrder = (
      await apiJson('/api/orders', {
        method: 'POST',
        token: buyer.token,
        body: { addressId: addr.id, paymentMethod: 'CARD' },
      })
    ).data;

    const intent = (
      await apiJson('/api/payments/create-intent', {
        method: 'POST',
        token: buyer.token,
        body: { orderId: retryOrder.id, paymentMethod: 'CARD' },
      })
    ).data;
    const sig = intent.mockSignature || signHmacSha256Hex(`${intent.gatewayOrderId}|${intent.transactionId}`, SANDBOX_SECRET);

    const verifyRes = await apiJson('/api/payments/verify', {
      method: 'POST',
      token: buyer.token,
      body: {
        orderId: retryOrder.id,
        transactionId: intent.transactionId,
        gatewayOrderId: intent.gatewayOrderId,
        signature: sig,
      },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.status, 'PAID');
    assert.equal((await apiJson(`/api/products/${prod.id}`)).data.stock, 3);
  });

  it('Journey 3: Multi-seller order cancellation restores inventory across vendors and notifies buyer', async () => {
    const buyer = await registerUniqueUser({ role: 'BUYER', prefix: 't4j3' });
    const addr = await createAddressForUser(buyer.token);
    const prod1 = await createSellerProduct(seller1Auth.token, { price: 900, stock: 4 });
    const prod2 = await createSellerProduct(seller2Auth.token, { price: 1100, stock: 6 });

    await apiJson('/api/cart/items', { method: 'POST', token: buyer.token, body: { productId: prod1.id, quantity: 2 } });
    await apiJson('/api/cart/items', { method: 'POST', token: buyer.token, body: { productId: prod2.id, quantity: 3 } });

    const order = (
      await apiJson('/api/orders', {
        method: 'POST',
        token: buyer.token,
        body: { addressId: addr.id, paymentMethod: 'COD' },
      })
    ).data;
    assert.equal(order.subOrders.length, 2);
    assert.equal((await apiJson(`/api/products/${prod1.id}`)).data.stock, 2);
    assert.equal((await apiJson(`/api/products/${prod2.id}`)).data.stock, 3);

    const cancelRes = await apiJson(`/api/orders/${order.id}/cancel`, {
      method: 'POST',
      token: buyer.token,
      body: { reason: 'Plan changed before dispatch' },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.orderStatus, 'CANCELLED');
    assert.ok(cancelRes.data.subOrders.every((s) => s.status === 'CANCELLED'));
    assert.ok(cancelRes.data.trackingEvents.some((t) => t.status === 'CANCELLED'));

    assert.equal((await apiJson(`/api/products/${prod1.id}`)).data.stock, 4);
    assert.equal((await apiJson(`/api/products/${prod2.id}`)).data.stock, 6);

    const notifs = (await apiJson('/api/notifications', { token: buyer.token })).data;
    assert.ok(notifs.some((n) => n.message.includes(order.orderNumber) && n.title.includes('Cancelled')));
  });

  it('Journey 4: Admin moderation lifecycle (user toggle, low-stock restock, flash deal lifecycle, JDBC summary)', async () => {
    const modTarget = await registerUniqueUser({ role: 'BUYER', prefix: 't4j4mod' });

    // Deactivate user -> login blocked
    const deact = await apiJson(`/api/admin/users/${modTarget.id}/toggle-active`, {
      method: 'PUT',
      token: adminAuth.token,
    });
    assert.equal(deact.status, 200);
    assert.equal(deact.data.active, false);

    const blockedLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { email: modTarget.email, password: modTarget.password },
    });
    assert.ok([400, 401, 403].includes(blockedLogin.status), `Deactivated login must fail, got ${blockedLogin.status}`);

    // Reactivate user -> login succeeds
    const react = await apiJson(`/api/admin/users/${modTarget.id}/toggle-active`, {
      method: 'PUT',
      token: adminAuth.token,
    });
    assert.equal(react.data.active, true);
    await loginAccount(modTarget.email, modTarget.password);

    // Low-stock detection & restock
    const lowProd = await createSellerProduct(seller1Auth.token, { price: 1500, stock: 2 });
    const lowList1 = (await apiJson('/api/admin/inventory/low-stock?threshold=10', { token: adminAuth.token })).data;
    assert.ok(lowList1.some((p) => p.id === lowProd.id));

    await apiJson(`/api/admin/inventory/${lowProd.id}/stock`, {
      method: 'PUT',
      token: adminAuth.token,
      body: { stock: 25 },
    });
    const lowList2 = (await apiJson('/api/admin/inventory/low-stock?threshold=10', { token: adminAuth.token })).data;
    assert.equal(lowList2.some((p) => p.id === lowProd.id), false);

    // Flash deal lifecycle
    const deal = (
      await apiJson('/api/admin/deals', {
        method: 'POST',
        token: adminAuth.token,
        body: { productId: lowProd.id, dealPrice: 999, stockLimit: 5 },
      })
    ).data;
    const toggled = (await apiJson(`/api/admin/deals/${deal.id}/toggle`, { method: 'PUT', token: adminAuth.token })).data;
    assert.equal(toggled.active, false);
    const deleted = await apiJson(`/api/admin/deals/${deal.id}`, { method: 'DELETE', token: adminAuth.token });
    assert.equal(deleted.status, 200);

    // JDBC sales summary
    const report = (await apiJson('/api/admin/reports/jdbc-sales-summary?topLimit=5', { token: adminAuth.token })).data;
    assert.ok(report.totalOrders >= 1);
    assert.ok(Array.isArray(report.topSellingProducts));
  });

  it('Journey 5: Multi-buyer concurrent race on last available stock unit (stock = 1)', async () => {
    const racerA = await registerUniqueUser({ role: 'BUYER', prefix: 't4racea' });
    const racerB = await registerUniqueUser({ role: 'BUYER', prefix: 't4raceb' });
    const [addrA, addrB] = await Promise.all([
      createAddressForUser(racerA.token),
      createAddressForUser(racerB.token),
    ]);

    const lastUnitProd = await createSellerProduct(seller1Auth.token, {
      title: `Last Unit Limited ${uniqueSuffix('race')}`,
      price: 1999,
      stock: 1,
    });

    await Promise.all([
      apiJson('/api/cart/items', { method: 'POST', token: racerA.token, body: { productId: lastUnitProd.id, quantity: 1 } }),
      apiJson('/api/cart/items', { method: 'POST', token: racerB.token, body: { productId: lastUnitProd.id, quantity: 1 } }),
    ]);

    const [resA, resB] = await Promise.all([
      apiJson('/api/orders', {
        method: 'POST',
        token: racerA.token,
        body: { addressId: addrA.id, paymentMethod: 'UPI' },
      }),
      apiJson('/api/orders', {
        method: 'POST',
        token: racerB.token,
        body: { addressId: addrB.id, paymentMethod: 'UPI' },
      }),
    ]);

    const outcomes = [resA, resB];
    const winners = outcomes.filter((r) => r.status === 200);
    const losers = outcomes.filter((r) => r.status === 400 || r.status === 409);

    assert.equal(winners.length, 1, `Expected exactly 1 winner in last-unit race, got ${winners.length} (${resA.status}, ${resB.status})`);
    assert.equal(losers.length, 1, `Expected exactly 1 loser with 400/409, got ${losers.length}`);

    const prodAfter = (await apiJson(`/api/products/${lastUnitProd.id}`)).data;
    assert.equal(prodAfter.stock, 0, 'Final stock must be 0 and never negative');
  });

  it('Journey 6: Auth rate limiting enforces 429 on brute-force burst without leaking stack traces', async () => {
    let saw429 = false;
    for (let batch = 0; batch < 8 && !saw429; batch++) {
      const results = await Promise.all(
        Array.from({ length: 15 }, () =>
          apiJson('/api/auth/login', {
            method: 'POST',
            body: { email: 'buyer@shopkart.com', password: 'InvalidBurstPassword!123' },
          })
        )
      );
      for (const r of results) {
        assert.notEqual(r.status, 500, `Login burst must never trigger 500: ${r.text}`);
        assert.equal(r.text.includes('at com.shopkart.'), false);
        if (r.status === 429) {
          assert.ok(r.headers.get('retry-after'), '429 response must include Retry-After header');
          saw429 = true;
        }
      }
    }
    assert.equal(saw429, true, 'Expected HTTP 429 Too Many Requests under sustained /api/auth/login brute-force burst');
  });
});
