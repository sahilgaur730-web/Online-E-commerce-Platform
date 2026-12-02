import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import {
  JWT_SECRET,
  SANDBOX_SECRET,
  WEBHOOK_SECRET,
  apiJson,
  apiMultipart,
  apiRaw,
  buildWebhookPayload,
  createAddressForUser,
  createJwtToken,
  createSellerProduct,
  createValidPngBuffer,
  getDefaultCategoryId,
  loginSeeded,
  registerUniqueUser,
  sendSignedWebhook,
  signHmacSha256Hex,
  uniqueSuffix,
} from './helpers.mjs';

describe('Tier 2 — Boundary, Validation, Security & BOLA Corner Cases', () => {
  let adminAuth;
  let seller1Auth;
  let seller2Auth;
  let buyerA;
  let buyerB;
  let defaultCategoryId;

  before(async () => {
    [adminAuth, seller1Auth, seller2Auth] = await Promise.all([
      loginSeeded('admin'),
      loginSeeded('seller1'),
      loginSeeded('seller2'),
    ]);
    buyerA = await registerUniqueUser({ role: 'BUYER', prefix: 't2buyera' });
    buyerB = await registerUniqueUser({ role: 'BUYER', prefix: 't2buyerb' });
    defaultCategoryId = await getDefaultCategoryId();
  });

  // -------------------------------------------------------------------------
  // 1. Checkout & Cart Boundaries (6 tests)
  // -------------------------------------------------------------------------
  describe('1. Checkout & Cart Boundaries', () => {
    it('rejects checkout with an empty cart (400)', async () => {
      const addr = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });

      const res = await apiJson('/api/orders', {
        method: 'POST',
        token: buyerA.token,
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });
      assert.equal(res.status, 400);
      assert.equal(res.success, false);
    });

    it('returns 404 for non-existent product ID on catalog and cart add', async () => {
      const prodRes = await apiJson('/api/products/99999991');
      assert.equal(prodRes.status, 404);

      const cartRes = await apiJson('/api/cart/items', {
        method: 'POST',
        token: buyerA.token,
        body: { productId: 99999991, quantity: 1 },
      });
      assert.equal(cartRes.status, 404);
    });

    it('rejects zero and negative quantities on POST /api/cart/items (400)', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { stock: 5 });

      const zeroRes = await apiJson('/api/cart/items', {
        method: 'POST',
        token: buyerA.token,
        body: { productId: prod.id, quantity: 0 },
      });
      assert.equal(zeroRes.status, 400);

      const negRes = await apiJson('/api/cart/items', {
        method: 'POST',
        token: buyerA.token,
        body: { productId: prod.id, quantity: -3 },
      });
      assert.equal(negRes.status, 400);
    });

    it('rejects adding quantity greater than available stock (400)', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { stock: 2 });
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });

      const res = await apiJson('/api/cart/items', {
        method: 'POST',
        token: buyerA.token,
        body: { productId: prod.id, quantity: 3 },
      });
      assert.equal(res.status, 400);
    });

    it('rejects checkout cleanly when stock drops below cart quantity without corrupting stock', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { stock: 5 });
      const addr = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', {
        method: 'POST',
        token: buyerA.token,
        body: { productId: prod.id, quantity: 4 },
      });

      // Seller reduces stock to 2 before checkout completes
      const stockUpd = await apiJson(`/api/seller/products/${prod.id}/stock`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { stock: 2 },
      });
      assert.equal(stockUpd.status, 200);

      const checkoutRes = await apiJson('/api/orders', {
        method: 'POST',
        token: buyerA.token,
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });
      assert.equal(checkoutRes.status, 400);

      const prodAfter = await apiJson(`/api/products/${prod.id}`);
      assert.equal(prodAfter.data.stock, 2, 'Stock must remain exact after failed oversell checkout');
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
    });

    it('rejects checkout with non-existent or another user address', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { stock: 5 });
      const addrB = await createAddressForUser(buyerB.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', {
        method: 'POST',
        token: buyerA.token,
        body: { productId: prod.id, quantity: 1 },
      });

      const missingAddr = await apiJson('/api/orders', {
        method: 'POST',
        token: buyerA.token,
        body: { addressId: 9999999, paymentMethod: 'UPI' },
      });
      assert.equal(missingAddr.status, 404);

      const foreignAddr = await apiJson('/api/orders', {
        method: 'POST',
        token: buyerA.token,
        body: { addressId: addrB.id, paymentMethod: 'UPI' },
      });
      assert.ok([403, 404].includes(foreignAddr.status), `Expected 403/404 for foreign address, got ${foreignAddr.status}`);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
    });
  });

  // -------------------------------------------------------------------------
  // 2. Payment & Webhook Boundaries (6 tests)
  // -------------------------------------------------------------------------
  describe('2. Payment & Webhook Boundaries', () => {
    it('rejects payment.captured webhook with tampered paise amount and leaves order PENDING', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 2000, stock: 5 });
      const addr = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', { method: 'POST', token: buyerA.token, body: { productId: prod.id, quantity: 1 } });

      const order = (
        await apiJson('/api/orders', {
          method: 'POST',
          token: buyerA.token,
          body: { addressId: addr.id, paymentMethod: 'UPI' },
        })
      ).data;

      // Tamper amount to 100 paise (INR 1.00) instead of 200000 paise
      const tamperedPayload = buildWebhookPayload({
        event: 'payment.captured',
        orderId: order.id,
        amountPaise: 100,
      });
      const whRes = await sendSignedWebhook(tamperedPayload);
      assert.ok([400, 401].includes(whRes.status), `Expected 400/401 for tampered amount, got ${whRes.status}`);

      const orderAfter = await apiJson(`/api/orders/${order.id}`, { token: buyerA.token });
      assert.equal(orderAfter.data.paymentStatus, 'PENDING', 'Order must remain unpaid on tampered webhook amount');
      assert.equal(orderAfter.data.orderStatus, 'PLACED');
    });

    it('rejects webhook with invalid HMAC signature (401) without mutating order', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 800, stock: 4 });
      const addr = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', { method: 'POST', token: buyerA.token, body: { productId: prod.id, quantity: 1 } });

      const order = (
        await apiJson('/api/orders', {
          method: 'POST',
          token: buyerA.token,
          body: { addressId: addr.id, paymentMethod: 'CARD' },
        })
      ).data;

      const payload = buildWebhookPayload({
        event: 'payment.captured',
        orderId: order.id,
        amountPaise: Math.round(Number(order.finalAmount) * 100),
      });
      const res = await sendSignedWebhook(payload, 'wrong_webhook_secret_xyz');
      assert.equal(res.status, 401);

      const orderAfter = await apiJson(`/api/orders/${order.id}`, { token: buyerA.token });
      assert.equal(orderAfter.data.paymentStatus, 'PENDING');
    });

    it('rejects webhook when X-Razorpay-Signature header is missing (401)', async () => {
      const payload = buildWebhookPayload({
        event: 'payment.captured',
        orderId: 1,
        amountPaise: 10000,
      });
      const res = await apiRaw('/api/payments/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      assert.equal(res.status, 401);
    });

    it('rejects POST /api/payments/verify with forged signature and leaves order unpaid', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 900, stock: 5 });
      const addr = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', { method: 'POST', token: buyerA.token, body: { productId: prod.id, quantity: 1 } });

      const order = (
        await apiJson('/api/orders', {
          method: 'POST',
          token: buyerA.token,
          body: { addressId: addr.id, paymentMethod: 'UPI' },
        })
      ).data;

      const intent = (
        await apiJson('/api/payments/create-intent', {
          method: 'POST',
          token: buyerA.token,
          body: { orderId: order.id, paymentMethod: 'UPI' },
        })
      ).data;

      const verifyRes = await apiJson('/api/payments/verify', {
        method: 'POST',
        token: buyerA.token,
        body: {
          orderId: order.id,
          transactionId: intent.transactionId,
          gatewayOrderId: intent.gatewayOrderId,
          signature: 'deadbeef00000000000000000000000000000000000000000000000000000000',
          success: true, // client-supplied success flag must be ignored
        },
      });
      assert.equal(verifyRes.status, 400);

      const orderAfter = await apiJson(`/api/orders/${order.id}`, { token: buyerA.token });
      assert.equal(orderAfter.data.paymentStatus, 'PENDING');
    });

    it('enforces duplicate webhook event idempotency (does not double-restore stock)', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 750, stock: 6 });
      const addr = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', { method: 'POST', token: buyerA.token, body: { productId: prod.id, quantity: 2 } });

      const order = (
        await apiJson('/api/orders', {
          method: 'POST',
          token: buyerA.token,
          body: { addressId: addr.id, paymentMethod: 'CARD' },
        })
      ).data;

      const evtId = `evt_dup_${uniqueSuffix('idemp')}`;
      const payload = buildWebhookPayload({
        eventId: evtId,
        event: 'payment.failed',
        orderId: order.id,
        amountPaise: Math.round(Number(order.finalAmount) * 100),
      });

      const first = await sendSignedWebhook(payload, WEBHOOK_SECRET);
      assert.equal(first.status, 200);
      const second = await sendSignedWebhook(payload, WEBHOOK_SECRET);
      assert.equal(second.status, 200);

      const prodAfter = await apiJson(`/api/products/${prod.id}`);
      assert.equal(prodAfter.data.stock, 6, 'Duplicate failure webhook must restore stock only once');
    });

    it('enforces Idempotency-Key replay on checkout and payment verification', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 1000, stock: 10 });
      const addr = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', { method: 'POST', token: buyerA.token, body: { productId: prod.id, quantity: 2 } });

      const orderKey = uniqueSuffix('idemord');
      const ord1 = await apiJson('/api/orders', {
        method: 'POST',
        token: buyerA.token,
        headers: { 'Idempotency-Key': orderKey },
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });
      const ord2 = await apiJson('/api/orders', {
        method: 'POST',
        token: buyerA.token,
        headers: { 'Idempotency-Key': orderKey },
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });

      assert.equal(ord1.status, 200);
      assert.equal(ord2.status, 200);
      assert.equal(ord2.data.id, ord1.data.id);
      assert.equal(ord2.data.orderNumber, ord1.data.orderNumber);

      const prodAfter = await apiJson(`/api/products/${prod.id}`);
      assert.equal(prodAfter.data.stock, 8, 'Idempotent order replay must not deduct stock twice');

      const intent = (
        await apiJson('/api/payments/create-intent', {
          method: 'POST',
          token: buyerA.token,
          body: { orderId: ord1.data.id, paymentMethod: 'UPI' },
        })
      ).data;
      const sig = intent.mockSignature || signHmacSha256Hex(`${intent.gatewayOrderId}|${intent.transactionId}`, SANDBOX_SECRET);

      const payKey = uniqueSuffix('idempay');
      const pay1 = await apiJson('/api/payments/verify', {
        method: 'POST',
        token: buyerA.token,
        headers: { 'Idempotency-Key': payKey },
        body: {
          orderId: ord1.data.id,
          transactionId: intent.transactionId,
          gatewayOrderId: intent.gatewayOrderId,
          signature: sig,
        },
      });
      const pay2 = await apiJson('/api/payments/verify', {
        method: 'POST',
        token: buyerA.token,
        headers: { 'Idempotency-Key': payKey },
        body: {
          orderId: ord1.data.id,
          transactionId: intent.transactionId,
          gatewayOrderId: intent.gatewayOrderId,
          signature: sig,
        },
      });
      assert.equal(pay1.status, 200);
      assert.equal(pay2.status, 200);
      assert.equal(pay2.data.status, 'PAID');
    });
  });

  // -------------------------------------------------------------------------
  // 3. JWT & Auth Boundaries (6 tests)
  // -------------------------------------------------------------------------
  describe('3. JWT & Auth Boundaries', () => {
    it('rejects unauthenticated requests to protected endpoints with 401', async () => {
      const res = await apiJson('/api/auth/me');
      assert.equal(res.status, 401);
    });

    it('rejects malformed Bearer JWT with 401', async () => {
      const res = await apiJson('/api/auth/me', { token: 'not.a.valid.jwt.token' });
      assert.equal(res.status, 401);
    });

    it('rejects JWT signed with a different secret key (401)', async () => {
      const wrongKeyToken = createJwtToken({
        sub: buyerA.email,
        id: buyerA.id,
        role: 'BUYER',
        secret: 'CompletelyDifferentSecretKeyWithSufficient256BitLength999999!',
      });
      const res = await apiJson('/api/auth/me', { token: wrongKeyToken });
      assert.equal(res.status, 401);
    });

    it('rejects expired JWT signed with valid secret key (401)', async () => {
      const expiredToken = createJwtToken({
        sub: buyerA.email,
        id: buyerA.id,
        role: 'BUYER',
        expOffsetSeconds: -3600,
        secret: JWT_SECRET,
      });
      const res = await apiJson('/api/auth/me', { token: expiredToken });
      assert.equal(res.status, 401);
    });

    it('blocks direct self-registration with role ADMIN (400)', async () => {
      const res = await apiJson('/api/auth/register', {
        method: 'POST',
        body: {
          name: 'Rogue Admin',
          email: `${uniqueSuffix('rogue')}@shopkart-e2e.test`,
          password: 'Password#123',
          role: 'ADMIN',
        },
      });
      assert.equal(res.status, 400);
    });

    it('rejects duplicate email registration (400) and invalid login password (401)', async () => {
      const dupRes = await apiJson('/api/auth/register', {
        method: 'POST',
        body: {
          name: 'Dup Buyer',
          email: buyerA.email,
          password: 'Password#123',
          role: 'BUYER',
        },
      });
      assert.equal(dupRes.status, 400);

      const badLogin = await apiJson('/api/auth/login', {
        method: 'POST',
        body: { email: buyerA.email, password: 'WrongPassword!999' },
      });
      assert.equal(badLogin.status, 401);
    });
  });

  // -------------------------------------------------------------------------
  // 4. RBAC & Cross-User BOLA (403) (6 tests)
  // -------------------------------------------------------------------------
  describe('4. RBAC & Cross-User BOLA (403)', () => {
    it('rejects BUYER calling /api/admin/** endpoints with 403', async () => {
      for (const path of ['/api/admin/dashboard', '/api/admin/users', '/api/admin/audit-logs', '/api/admin/reports/jdbc-sales-summary']) {
        const res = await apiJson(path, { token: buyerA.token });
        assert.equal(res.status, 403, `Expected 403 for BUYER on ${path}, got ${res.status}`);
      }
    });

    it('rejects BUYER calling /api/seller/** endpoints with 403', async () => {
      const dash = await apiJson('/api/seller/dashboard', { token: buyerA.token });
      assert.equal(dash.status, 403);
      const prods = await apiJson('/api/seller/products', { token: buyerA.token });
      assert.equal(prods.status, 403);
    });

    it('rejects SELLER calling /api/admin/** endpoints with 403', async () => {
      const res = await apiJson('/api/admin/dashboard', { token: seller1Auth.token });
      assert.equal(res.status, 403);
    });

    it('blocks cross-buyer BOLA access to foreign order read, cancel, and payment (403)', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 900, stock: 5 });
      const addrA = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', { method: 'POST', token: buyerA.token, body: { productId: prod.id, quantity: 1 } });

      const orderA = (
        await apiJson('/api/orders', {
          method: 'POST',
          token: buyerA.token,
          body: { addressId: addrA.id, paymentMethod: 'UPI' },
        })
      ).data;

      const getRes = await apiJson(`/api/orders/${orderA.id}`, { token: buyerB.token });
      assert.equal(getRes.status, 403, `Expected 403 for foreign order GET, got ${getRes.status}`);

      const cancelRes = await apiJson(`/api/orders/${orderA.id}/cancel`, {
        method: 'POST',
        token: buyerB.token,
        body: { reason: 'BOLA attempt' },
      });
      assert.equal(cancelRes.status, 403, `Expected 403 for foreign order cancel, got ${cancelRes.status}`);

      const payIntentRes = await apiJson('/api/payments/create-intent', {
        method: 'POST',
        token: buyerB.token,
        body: { orderId: orderA.id, paymentMethod: 'UPI' },
      });
      assert.equal(payIntentRes.status, 403, `Expected 403 for foreign payment intent, got ${payIntentRes.status}`);
    });

    it('blocks cross-buyer BOLA modification of foreign cart items (403) and addresses (403/404)', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 600, stock: 5 });
      const addrA = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      const cartA = (
        await apiJson('/api/cart/items', {
          method: 'POST',
          token: buyerA.token,
          body: { productId: prod.id, quantity: 1 },
        })
      ).data;
      const itemId = cartA.items[0].id;

      const updCart = await apiJson(`/api/cart/items/${itemId}`, {
        method: 'PUT',
        token: buyerB.token,
        body: { quantity: 2 },
      });
      assert.equal(updCart.status, 403, `Expected 403 for foreign cart update, got ${updCart.status}`);

      const delCart = await apiJson(`/api/cart/items/${itemId}`, {
        method: 'DELETE',
        token: buyerB.token,
      });
      assert.equal(delCart.status, 403, `Expected 403 for foreign cart delete, got ${delCart.status}`);

      const delAddr = await apiJson(`/api/addresses/${addrA.id}`, {
        method: 'DELETE',
        token: buyerB.token,
      });
      assert.ok([403, 404].includes(delAddr.status));

      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
    });

    it('blocks cross-seller BOLA modification of another seller product and sub-order (403)', async () => {
      const seller1Prod = await createSellerProduct(seller1Auth.token, { price: 700, stock: 5 });
      const addrA = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', { method: 'POST', token: buyerA.token, body: { productId: seller1Prod.id, quantity: 1 } });

      const order = (
        await apiJson('/api/orders', {
          method: 'POST',
          token: buyerA.token,
          body: { addressId: addrA.id, paymentMethod: 'COD' },
        })
      ).data;
      const subOrderId = order.subOrders[0].id;

      const updProd = await apiJson(`/api/seller/products/${seller1Prod.id}`, {
        method: 'PUT',
        token: seller2Auth.token,
        body: {
          title: 'Hijacked',
          brand: 'Hijack',
          price: 10,
          stock: 1,
          categoryId: defaultCategoryId,
        },
      });
      assert.equal(updProd.status, 403, `Expected 403 for cross-seller product update, got ${updProd.status}`);

      const stockProd = await apiJson(`/api/seller/products/${seller1Prod.id}/stock`, {
        method: 'PUT',
        token: seller2Auth.token,
        body: { stock: 0 },
      });
      assert.equal(stockProd.status, 403, `Expected 403 for cross-seller stock update, got ${stockProd.status}`);

      const subUpd = await apiJson(`/api/orders/sub-orders/${subOrderId}/status`, {
        method: 'PUT',
        token: seller2Auth.token,
        body: { status: 'CONFIRMED' },
      });
      assert.equal(subUpd.status, 403, `Expected 403 for cross-seller sub-order update, got ${subUpd.status}`);
    });
  });

  // -------------------------------------------------------------------------
  // 5. Upload, Validation & State Machine Boundaries (6 tests)
  // -------------------------------------------------------------------------
  describe('5. Upload, Validation & State Machine Boundaries', () => {
    it('rejects spoofed image/png MIME upload carrying executable/HTML bytes (400)', async () => {
      const fakeBytes = Buffer.from('MZ\x90\x00<script>alert(1)</script>not-an-image', 'utf8');
      const res = await apiMultipart('/api/seller/upload', {
        token: seller1Auth.token,
        buffer: fakeBytes,
        filename: 'payload.png',
        mimeType: 'image/png',
      });
      assert.equal(res.status, 400, `Expected 400 for spoofed magic bytes, got ${res.status}: ${res.text}`);
    });

    it('rejects disallowed file extensions (.svg, .exe) even with valid image bytes (400)', async () => {
      const pngBytes = createValidPngBuffer();
      const svgRes = await apiMultipart('/api/seller/upload', {
        token: seller1Auth.token,
        buffer: pngBytes,
        filename: 'vector.svg',
        mimeType: 'image/png',
      });
      assert.equal(svgRes.status, 400);

      const exeRes = await apiMultipart('/api/seller/upload', {
        token: seller1Auth.token,
        buffer: pngBytes,
        filename: '../../evil.exe',
        mimeType: 'application/octet-stream',
      });
      assert.equal(exeRes.status, 400);
    });

    it('rejects empty 0-byte multipart file upload (400)', async () => {
      const res = await apiMultipart('/api/seller/upload', {
        token: seller1Auth.token,
        buffer: Buffer.alloc(0),
        filename: 'empty.png',
        mimeType: 'image/png',
      });
      assert.equal(res.status, 400);
    });

    it('rejects invalid order status skips, rewinds, and cancel-after-shipped (400)', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 850, stock: 5 });
      const addr = await createAddressForUser(buyerA.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: buyerA.token });
      await apiJson('/api/cart/items', { method: 'POST', token: buyerA.token, body: { productId: prod.id, quantity: 1 } });

      const orderId = (
        await apiJson('/api/orders', {
          method: 'POST',
          token: buyerA.token,
          body: { addressId: addr.id, paymentMethod: 'COD' },
        })
      ).data.id;

      // Skip PLACED -> DELIVERED
      const skip = await apiJson(`/api/orders/${orderId}/status`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { status: 'DELIVERED' },
      });
      assert.equal(skip.status, 400);

      // Advance PLACED -> CONFIRMED -> SHIPPED
      await apiJson(`/api/orders/${orderId}/status`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { status: 'CONFIRMED' },
      });

      // Rewind CONFIRMED -> PLACED
      const rewind = await apiJson(`/api/orders/${orderId}/status`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { status: 'PLACED' },
      });
      assert.equal(rewind.status, 400);

      await apiJson(`/api/orders/${orderId}/status`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { status: 'SHIPPED' },
      });

      const cancelShipped = await apiJson(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        token: buyerA.token,
        body: { reason: 'Too late' },
      });
      assert.equal(cancelShipped.status, 400);
    });

    it('rejects negative stock, zero/negative price, and oversized SKU on DTO validation (400)', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { stock: 5 });

      const negStock = await apiJson(`/api/seller/products/${prod.id}/stock`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { stock: -5 },
      });
      assert.equal(negStock.status, 400);

      const badProd = await apiJson('/api/seller/products', {
        method: 'POST',
        token: seller1Auth.token,
        body: {
          title: 'Invalid Price Product',
          brand: 'BrandX',
          price: 0,
          stock: 1,
          sku: 'X'.repeat(70),
          categoryId: defaultCategoryId,
        },
      });
      assert.equal(badProd.status, 400);

      const badDeal = await apiJson('/api/admin/deals', {
        method: 'POST',
        token: adminAuth.token,
        body: {
          productId: prod.id,
          dealPrice: 100,
          stockLimit: 0,
        },
      });
      assert.equal(badDeal.status, 400);
    });

    it('rejects seller self-review, duplicate buyer review, and out-of-range star rating (400)', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { stock: 5 });

      const selfReview = await apiJson(`/api/products/${prod.id}/reviews`, {
        method: 'POST',
        token: seller1Auth.token,
        body: { rating: 5, title: 'Best', comment: 'Totally unbiased' },
      });
      assert.equal(selfReview.status, 400);

      const badRating = await apiJson(`/api/products/${prod.id}/reviews`, {
        method: 'POST',
        token: buyerA.token,
        body: { rating: 6, title: 'Too high', comment: 'Out of bounds' },
      });
      assert.equal(badRating.status, 400);

      const first = await apiJson(`/api/products/${prod.id}/reviews`, {
        method: 'POST',
        token: buyerA.token,
        body: { rating: 4, title: 'Good', comment: 'Nice item' },
      });
      assert.equal(first.status, 200);

      const dup = await apiJson(`/api/products/${prod.id}/reviews`, {
        method: 'POST',
        token: buyerA.token,
        body: { rating: 5, title: 'Again', comment: 'Duplicate attempt' },
      });
      assert.equal(dup.status, 400);
    });
  });
});
