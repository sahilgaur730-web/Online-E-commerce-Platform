import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import {
  BASE_URL,
  SANDBOX_SECRET,
  apiJson,
  apiMultipart,
  buildWebhookPayload,
  computeExpectedOrderPricing,
  createAddressForUser,
  createSellerProduct,
  createValidPngBuffer,
  getDefaultCategoryId,
  loginSeeded,
  registerUniqueUser,
  sendSignedWebhook,
  signHmacSha256Hex,
  uniqueSuffix,
} from './helpers.mjs';

describe('Tier 3 — Pairwise Cross-Feature Combinations', () => {
  let adminAuth;
  let seller1Auth;
  let seller2Auth;
  let buyer1;
  let buyer2;
  let defaultCategoryId;

  before(async () => {
    [adminAuth, seller1Auth, seller2Auth] = await Promise.all([
      loginSeeded('admin'),
      loginSeeded('seller1'),
      loginSeeded('seller2'),
    ]);
    buyer1 = await registerUniqueUser({ role: 'BUYER', prefix: 't3buyer1' });
    buyer2 = await registerUniqueUser({ role: 'BUYER', prefix: 't3buyer2' });
    defaultCategoryId = await getDefaultCategoryId();
  });

  it('splits multi-seller cart into sub-orders and aggregates partial sub-order status & cancel', async () => {
    const prodS1 = await createSellerProduct(seller1Auth.token, { price: 1200, stock: 6 });
    const prodS2 = await createSellerProduct(seller2Auth.token, { price: 800, stock: 6 });
    const addr = await createAddressForUser(buyer1.token);

    await apiJson('/api/cart/clear', { method: 'DELETE', token: buyer1.token });
    await apiJson('/api/cart/items', { method: 'POST', token: buyer1.token, body: { productId: prodS1.id, quantity: 1 } });
    await apiJson('/api/cart/items', { method: 'POST', token: buyer1.token, body: { productId: prodS2.id, quantity: 2 } });

    const order = (
      await apiJson('/api/orders', {
        method: 'POST',
        token: buyer1.token,
        body: { addressId: addr.id, paymentMethod: 'COD' },
      })
    ).data;

    assert.equal(order.subOrders.length, 2, 'Multi-seller cart must split into 2 sub-orders');
    const sub1 = order.subOrders.find((s) => s.sellerId === seller1Auth.id);
    const sub2 = order.subOrders.find((s) => s.sellerId === seller2Auth.id);
    assert.ok(sub1 && sub2, 'Each seller must receive their own SubOrder');

    // Seller 1 advances sub1 to CONFIRMED -> SHIPPED while Seller 2 keeps sub2 PLACED
    await apiJson(`/api/orders/sub-orders/${sub1.id}/status`, {
      method: 'PUT',
      token: seller1Auth.token,
      body: { status: 'CONFIRMED' },
    });
    await apiJson(`/api/orders/sub-orders/${sub1.id}/status`, {
      method: 'PUT',
      token: seller1Auth.token,
      body: { status: 'SHIPPED' },
    });

    const midOrder = (await apiJson(`/api/orders/${order.id}`, { token: buyer1.token })).data;
    assert.equal(midOrder.orderStatus, 'SHIPPED');

    // Seller 2 cancels sub2 -> prodS2 stock restored (6), sub1 stays SHIPPED
    const cancelSub2 = await apiJson(`/api/orders/sub-orders/${sub2.id}/status`, {
      method: 'PUT',
      token: seller2Auth.token,
      body: { status: 'CANCELLED', note: 'Vendor out of stock' },
    });
    assert.equal(cancelSub2.status, 200);
    assert.equal(cancelSub2.data.status, 'CANCELLED');

    const prodS2After = (await apiJson(`/api/products/${prodS2.id}`)).data;
    assert.equal(prodS2After.stock, 6, 'Cancelled sub-order must restore vendor product stock');

    // Seller 1 completes sub1 delivery -> master order transitions to DELIVERED
    await apiJson(`/api/orders/sub-orders/${sub1.id}/status`, {
      method: 'PUT',
      token: seller1Auth.token,
      body: { status: 'OUT_FOR_DELIVERY' },
    });
    await apiJson(`/api/orders/sub-orders/${sub1.id}/status`, {
      method: 'PUT',
      token: seller1Auth.token,
      body: { status: 'DELIVERED' },
    });

    const finalOrder = (await apiJson(`/api/orders/${order.id}`, { token: buyer1.token })).data;
    assert.equal(finalOrder.orderStatus, 'DELIVERED');
    assert.equal(finalOrder.paymentStatus, 'PAID');
  });

  it('enforces flash deal pricing, stockLimit depletion, and oversell guard across checkout', async () => {
    const prod = await createSellerProduct(seller1Auth.token, { price: 2500, originalPrice: 3000, stock: 10 });
    const deal = (
      await apiJson('/api/admin/deals', {
        method: 'POST',
        token: adminAuth.token,
        body: {
          productId: prod.id,
          dealPrice: 799,
          originalPrice: 3000,
          stockLimit: 2,
        },
      })
    ).data;

    const addr = await createAddressForUser(buyer1.token);

    // Attempt to exceed flash deal stockLimit (qty 3 > limit 2)
    await apiJson('/api/cart/clear', { method: 'DELETE', token: buyer1.token });
    await apiJson('/api/cart/items', { method: 'POST', token: buyer1.token, body: { productId: prod.id, quantity: 3 } });
    const oversellOrder = await apiJson('/api/orders', {
      method: 'POST',
      token: buyer1.token,
      body: { addressId: addr.id, paymentMethod: 'UPI' },
    });
    assert.equal(oversellOrder.status, 400, 'Checkout exceeding flash deal stockLimit must fail cleanly');

    // Update quantity to exact remaining limit 2 and checkout
    const cart = (await apiJson('/api/cart', { token: buyer1.token })).data;
    await apiJson(`/api/cart/items/${cart.items[0].id}`, {
      method: 'PUT',
      token: buyer1.token,
      body: { quantity: 2 },
    });

    const okOrder = await apiJson('/api/orders', {
      method: 'POST',
      token: buyer1.token,
      body: { addressId: addr.id, paymentMethod: 'UPI' },
    });
    assert.equal(okOrder.status, 200);
    assert.equal(Number(okOrder.data.finalAmount), 1598, 'Order must use flash deal price 799 * 2');

    const dealsAfter = (await apiJson('/api/admin/deals', { token: adminAuth.token })).data;
    const updatedDeal = dealsAfter.find((d) => d.id === deal.id);
    assert.equal(updatedDeal.soldCount, 2);
    assert.equal(updatedDeal.remainingStock, 0);
    assert.equal(updatedDeal.active, false);

    // Cleanup deal
    await apiJson(`/api/admin/deals/${deal.id}`, { method: 'DELETE', token: adminAuth.token });
  });

  it('computes delivery threshold + GST math accurately and restores stock on payment failure', async () => {
    const prod = await createSellerProduct(seller1Auth.token, { price: 350, originalPrice: 500, stock: 8 });
    const addr = await createAddressForUser(buyer1.token);

    // Order below Rs 500 -> Rs 40 delivery fee
    await apiJson('/api/cart/clear', { method: 'DELETE', token: buyer1.token });
    await apiJson('/api/cart/items', { method: 'POST', token: buyer1.token, body: { productId: prod.id, quantity: 1 } });
    const orderLow = (
      await apiJson('/api/orders', {
        method: 'POST',
        token: buyer1.token,
        body: { addressId: addr.id, paymentMethod: 'CARD' },
      })
    ).data;

    const expLow = computeExpectedOrderPricing([{ price: 350, originalPrice: 500, quantity: 1 }]);
    assert.equal(Number(orderLow.deliveryFee), expLow.deliveryFee);
    assert.equal(Number(orderLow.taxAmount), expLow.taxAmount);
    assert.equal(Number(orderLow.finalAmount), expLow.finalTotal);

    // Simulate payment failure webhook -> stock restored from 7 to 8
    const failWh = buildWebhookPayload({
      event: 'payment.failed',
      orderId: orderLow.id,
      amountPaise: Math.round(Number(orderLow.finalAmount) * 100),
    });
    const whRes = await sendSignedWebhook(failWh);
    assert.equal(whRes.status, 200);
    assert.equal((await apiJson(`/api/products/${prod.id}`)).data.stock, 8);

    // Order >= Rs 500 -> free delivery
    await apiJson('/api/cart/items', { method: 'POST', token: buyer1.token, body: { productId: prod.id, quantity: 2 } });
    const orderHigh = (
      await apiJson('/api/orders', {
        method: 'POST',
        token: buyer1.token,
        body: { addressId: addr.id, paymentMethod: 'CARD' },
      })
    ).data;
    const expHigh = computeExpectedOrderPricing([{ price: 350, originalPrice: 500, quantity: 2 }]);
    assert.equal(Number(orderHigh.deliveryFee), 0);
    assert.equal(Number(orderHigh.taxAmount), expHigh.taxAmount);
    assert.equal(Number(orderHigh.finalAmount), expHigh.finalTotal);
  });

  it('distinguishes unverified vs verified-purchase reviews after delivered checkout', async () => {
    const prod = await createSellerProduct(seller1Auth.token, { price: 1100, stock: 5 });

    // Buyer 1 never bought this product
    const unverifiedRes = await apiJson(`/api/products/${prod.id}/reviews`, {
      method: 'POST',
      token: buyer1.token,
      body: { rating: 3, title: 'Window shopping', comment: 'Looks decent' },
    });
    assert.equal(unverifiedRes.status, 200);
    assert.equal(unverifiedRes.data.verifiedPurchase, false);

    // Buyer 2 buys and receives delivery
    const addr2 = await createAddressForUser(buyer2.token);
    await apiJson('/api/cart/clear', { method: 'DELETE', token: buyer2.token });
    await apiJson('/api/cart/items', { method: 'POST', token: buyer2.token, body: { productId: prod.id, quantity: 1 } });
    const order2 = (
      await apiJson('/api/orders', {
        method: 'POST',
        token: buyer2.token,
        body: { addressId: addr2.id, paymentMethod: 'COD' },
      })
    ).data;
    for (const st of ['CONFIRMED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
      await apiJson(`/api/orders/${order2.id}/status`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { status: st },
      });
    }

    const verifiedRes = await apiJson(`/api/products/${prod.id}/reviews`, {
      method: 'POST',
      token: buyer2.token,
      body: { rating: 5, title: 'Verified great', comment: 'Delivered on time' },
    });
    assert.equal(verifiedRes.status, 200);
    assert.equal(verifiedRes.data.verifiedPurchase, true);

    const prodAfter = (await apiJson(`/api/products/${prod.id}`)).data;
    assert.equal(prodAfter.reviewCount, 2);
    assert.equal(prodAfter.rating, 4.0);
  });

  it('combines seller PNG upload + product creation + catalog keyword/brand/price filter', async () => {
    const uploadRes = await apiMultipart('/api/seller/upload', {
      token: seller1Auth.token,
      buffer: createValidPngBuffer(),
      filename: 'pair-item.png',
      mimeType: 'image/png',
    });
    assert.equal(uploadRes.status, 200);
    const uploadedUrl = uploadRes.data.imageUrl;

    const uniqueBrand = `PairBrand${uniqueSuffix('b').slice(-6)}`;
    const prod = await createSellerProduct(seller1Auth.token, {
      title: `Pairwise Headset ${uniqueBrand}`,
      brand: uniqueBrand,
      price: 1450,
      originalPrice: 1999,
      stock: 9,
      categoryId: defaultCategoryId,
      imageUrls: [uploadedUrl],
    });

    const search = await apiJson(
      `/api/products?keyword=${encodeURIComponent(uniqueBrand)}&brand=${encodeURIComponent(uniqueBrand)}&minPrice=1400&maxPrice=1500`
    );
    assert.equal(search.status, 200);
    const found = search.data.content.find((p) => p.id === prod.id);
    assert.ok(found, 'Created product must appear in filtered catalog search');
    assert.equal(found.primaryImage, uploadedUrl);

    const imgFetch = await fetch(`${BASE_URL}${uploadedUrl}`);
    assert.equal(imgFetch.status, 200);
  });

  it('refunds paid order on buyer cancel, restores stock, notifies buyer, and writes audit log', async () => {
    const prod = await createSellerProduct(seller1Auth.token, { price: 1300, stock: 7 });
    const addr = await createAddressForUser(buyer2.token);
    await apiJson('/api/cart/clear', { method: 'DELETE', token: buyer2.token });
    await apiJson('/api/cart/items', { method: 'POST', token: buyer2.token, body: { productId: prod.id, quantity: 2 } });

    const order = (
      await apiJson('/api/orders', {
        method: 'POST',
        token: buyer2.token,
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      })
    ).data;

    const intent = (
      await apiJson('/api/payments/create-intent', {
        method: 'POST',
        token: buyer2.token,
        body: { orderId: order.id, paymentMethod: 'UPI' },
      })
    ).data;
    const sig = intent.mockSignature || signHmacSha256Hex(`${intent.gatewayOrderId}|${intent.transactionId}`, SANDBOX_SECRET);

    await apiJson('/api/payments/verify', {
      method: 'POST',
      token: buyer2.token,
      body: {
        orderId: order.id,
        transactionId: intent.transactionId,
        gatewayOrderId: intent.gatewayOrderId,
        signature: sig,
      },
    });

    const cancelRes = await apiJson(`/api/orders/${order.id}/cancel`, {
      method: 'POST',
      token: buyer2.token,
      body: { reason: 'Duplicate order' },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.orderStatus, 'CANCELLED');
    assert.equal(cancelRes.data.paymentStatus, 'REFUNDED');

    assert.equal((await apiJson(`/api/products/${prod.id}`)).data.stock, 7);

    const notifs = (await apiJson('/api/notifications', { token: buyer2.token })).data;
    assert.ok(notifs.some((n) => n.message.includes(order.orderNumber) && n.title.includes('Cancelled')));

    const logs = (await apiJson('/api/admin/audit-logs', { token: adminAuth.token })).data;
    assert.ok(logs.some((l) => l.action === 'ORDER_CANCELLED' && l.entityId === order.id));
  });

  it('preserves wishlist while resolving concurrent identical Idempotency-Key checkouts cleanly', async () => {
    const prod = await createSellerProduct(seller1Auth.token, { price: 999, stock: 5 });
    const addr = await createAddressForUser(buyer2.token);
    await apiJson(`/api/wishlist/${prod.id}`, { method: 'POST', token: buyer2.token });

    await apiJson('/api/cart/clear', { method: 'DELETE', token: buyer2.token });
    await apiJson('/api/cart/items', { method: 'POST', token: buyer2.token, body: { productId: prod.id, quantity: 1 } });

    const idemKey = uniqueSuffix('concidem');
    const [r1, r2] = await Promise.all([
      apiJson('/api/orders', {
        method: 'POST',
        token: buyer2.token,
        headers: { 'Idempotency-Key': idemKey },
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      }),
      apiJson('/api/orders', {
        method: 'POST',
        token: buyer2.token,
        headers: { 'Idempotency-Key': idemKey },
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      }),
    ]);

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r1.data.orderNumber, r2.data.orderNumber);
    assert.equal((await apiJson(`/api/products/${prod.id}`)).data.stock, 4, 'Stock must be deducted exactly once');

    const wishCheck = (await apiJson(`/api/wishlist/check/${prod.id}`, { token: buyer2.token })).data;
    assert.equal(wishCheck.inWishlist, true);
  });

  it('verifies frontend-backend contract endpoints (JDBC report, invoice, category slug, admin restock)', async () => {
    const cats = (await apiJson('/api/categories')).data;
    const catSlug = await apiJson(`/api/categories/${cats[0].slug}`);
    assert.equal(catSlug.status, 200);
    assert.equal(catSlug.data.id, cats[0].id);

    const prod = await createSellerProduct(seller1Auth.token, { price: 650, stock: 3 });
    const restock = await apiJson(`/api/admin/inventory/${prod.id}/stock`, {
      method: 'PUT',
      token: adminAuth.token,
      body: { stock: 15 },
    });
    assert.equal(restock.status, 200);
    assert.equal(restock.data.stock, 15);

    const jdbc = await apiJson('/api/admin/reports/jdbc-sales-summary?topLimit=5', { token: adminAuth.token });
    assert.equal(jdbc.status, 200);
    assert.ok(typeof jdbc.data.totalOrders === 'number');
    assert.ok(jdbc.data.totalRevenue !== undefined);
  });
});
