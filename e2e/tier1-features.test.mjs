import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import {
  FRONTEND_DIST_DIR,
  FRONTEND_URL,
  SANDBOX_SECRET,
  apiJson,
  apiMultipart,
  apiRaw,
  buildWebhookPayload,
  computeExpectedOrderPricing,
  createAddressForUser,
  createSellerProduct,
  createValidJpegBuffer,
  createValidPngBuffer,
  getDefaultCategoryId,
  loginSeeded,
  registerUniqueUser,
  sendSignedWebhook,
  signHmacSha256Hex,
  uniqueSuffix,
} from './helpers.mjs';

describe('Tier 1 — Core Feature Coverage (All 15 Controllers & Frontend Bundle)', () => {
  let adminAuth;
  let seller1Auth;
  let seller2Auth;
  let seededBuyerAuth;
  let tier1Buyer;
  let defaultCategoryId;

  before(async () => {
    [adminAuth, seller1Auth, seller2Auth, seededBuyerAuth] = await Promise.all([
      loginSeeded('admin'),
      loginSeeded('seller1'),
      loginSeeded('seller2'),
      loginSeeded('buyer'),
    ]);
    tier1Buyer = await registerUniqueUser({ role: 'BUYER', prefix: 't1buyer' });
    defaultCategoryId = await getDefaultCategoryId();
  });

  // -------------------------------------------------------------------------
  // 1. Auth & Profile (5 tests)
  // -------------------------------------------------------------------------
  describe('1. Auth & Profile', () => {
    it('registers a new BUYER account and returns a valid 3-part JWT', async () => {
      const user = await registerUniqueUser({ role: 'BUYER', prefix: 't1regbuyer' });
      assert.equal(user.role, 'BUYER');
      assert.equal(user.token.split('.').length, 3, 'JWT must contain 3 base64url segments');
      const payload = JSON.parse(Buffer.from(user.token.split('.')[1], 'base64url').toString('utf8'));
      assert.equal(payload.sub, user.email);
      assert.equal(payload.role, 'BUYER');
    });

    it('registers a new SELLER account with storeName and storeDescription', async () => {
      const seller = await registerUniqueUser({
        role: 'SELLER',
        prefix: 't1regseller',
        storeName: 'Apex Electronics E2E',
        storeDescription: 'Trusted gadgets',
      });
      assert.equal(seller.role, 'SELLER');
      assert.equal(seller.storeName, 'Apex Electronics E2E');
    });

    it('authenticates seeded buyer, seller, and admin roles cleanly', async () => {
      assert.equal(adminAuth.role, 'ADMIN');
      assert.equal(seller1Auth.role, 'SELLER');
      assert.equal(seededBuyerAuth.role, 'BUYER');
    });

    it('retrieves authenticated profile via GET /api/auth/me without leaking password', async () => {
      const res = await apiJson('/api/auth/me', { token: tier1Buyer.token });
      assert.equal(res.status, 200);
      assert.equal(res.success, true);
      assert.equal(res.data.email, tier1Buyer.email);
      assert.equal(res.data.role, 'BUYER');
      assert.equal(res.data.active, true);
      assert.equal(res.data.password, undefined, 'Password hash must never be serialized');
    });

    it('updates profile name and phone via PUT /api/auth/profile and persists changes', async () => {
      const newName = 'Tier1 Updated Buyer';
      const newPhone = '9811223344';
      const updateRes = await apiJson('/api/auth/profile', {
        method: 'PUT',
        token: tier1Buyer.token,
        body: { name: newName, phone: newPhone },
      });
      assert.equal(updateRes.status, 200);
      assert.equal(updateRes.data.name, newName);
      assert.equal(updateRes.data.phone, newPhone);

      const meRes = await apiJson('/api/auth/me', { token: tier1Buyer.token });
      assert.equal(meRes.data.name, newName);
      assert.equal(meRes.data.phone, newPhone);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Catalog, Search, Categories & Deals (6 tests)
  // -------------------------------------------------------------------------
  describe('2. Catalog, Search, Categories & Deals', () => {
    it('lists paginated products with default sorting via GET /api/products', async () => {
      const res = await apiJson('/api/products?page=0&size=8');
      assert.equal(res.status, 200);
      assert.equal(res.success, true);
      assert.ok(Array.isArray(res.data.content), 'Paged response must contain content array');
      assert.ok(res.data.content.length > 0 && res.data.content.length <= 8);
      assert.ok(res.data.page?.totalElements >= res.data.content.length || res.data.totalElements >= res.data.content.length);
    });

    it('filters products by keyword, minPrice, maxPrice, and sorts by price_asc', async () => {
      const res = await apiJson('/api/products?minPrice=500&maxPrice=150000&sortBy=price_asc&size=10');
      assert.equal(res.status, 200);
      const items = res.data.content;
      assert.ok(items.length > 0);
      for (let i = 0; i < items.length; i++) {
        assert.ok(Number(items[i].price) >= 500 && Number(items[i].price) <= 150000);
        if (i > 0) {
          assert.ok(Number(items[i].price) >= Number(items[i - 1].price), 'price_asc sort order violated');
        }
      }
    });

    it('retrieves single product detail via GET /api/products/{id}', async () => {
      const list = await apiJson('/api/products?size=1');
      const firstId = list.data.content[0].id;
      const res = await apiJson(`/api/products/${firstId}`);
      assert.equal(res.status, 200);
      assert.equal(res.data.id, firstId);
      assert.ok(res.data.title);
      assert.ok(res.data.sku);
    });

    it('returns curated featured, deals, top-offers, and brands lists', async () => {
      const [featured, deals, topOffers, brands] = await Promise.all([
        apiJson('/api/products/featured'),
        apiJson('/api/products/deals'),
        apiJson('/api/products/top-offers'),
        apiJson(`/api/products/brands?categoryId=${defaultCategoryId}`),
      ]);
      assert.equal(featured.status, 200);
      assert.ok(Array.isArray(featured.data));
      assert.equal(deals.status, 200);
      assert.ok(Array.isArray(deals.data));
      assert.equal(topOffers.status, 200);
      assert.ok(Array.isArray(topOffers.data));
      assert.equal(brands.status, 200);
      assert.ok(Array.isArray(brands.data));
    });

    it('retrieves all categories, top-level categories, and category by slug', async () => {
      const all = await apiJson('/api/categories');
      assert.equal(all.status, 200);
      assert.ok(all.data.length >= 6);

      const top = await apiJson('/api/categories/top');
      assert.equal(top.status, 200);
      assert.ok(top.data.length > 0);

      const slug = all.data[0].slug;
      const bySlug = await apiJson(`/api/categories/${slug}`);
      assert.equal(bySlug.status, 200);
      assert.equal(bySlug.data.slug, slug);
    });

    it('retrieves active flash deals payload via GET /api/deals/active', async () => {
      const res = await apiJson('/api/deals/active');
      assert.equal(res.status, 200);
      assert.ok(res.data.serverTime);
      assert.ok(Array.isArray(res.data.deals));
      assert.ok(['ACTIVE', 'EXPIRED'].includes(res.data.status));
    });
  });

  // -------------------------------------------------------------------------
  // 3. Cart, Addresses & Wishlist (6 tests)
  // -------------------------------------------------------------------------
  describe('3. Cart, Addresses & Wishlist', () => {
    it('adds item under ₹500 to cart and applies ₹40 delivery fee', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 300, originalPrice: 400, stock: 10 });
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });

      const res = await apiJson('/api/cart/items', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { productId: prod.id, quantity: 1 },
      });
      assert.equal(res.status, 200);
      assert.equal(res.data.totalItems, 1);
      assert.equal(Number(res.data.deliveryFee), 40);
      assert.equal(Number(res.data.finalTotal), 340);
    });

    it('updates cart item quantity above ₹500 threshold and waives delivery fee', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 300, originalPrice: 400, stock: 10 });
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      const added = await apiJson('/api/cart/items', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { productId: prod.id, quantity: 1 },
      });
      const itemId = added.data.items[0].id;
      const res = await apiJson(`/api/cart/items/${itemId}`, {
        method: 'PUT',
        token: tier1Buyer.token,
        body: { quantity: 2 },
      });
      assert.equal(res.status, 200);
      assert.equal(res.data.totalItems, 2);
      assert.equal(Number(res.data.deliveryFee), 0);
      assert.equal(Number(res.data.finalTotal), 600);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
    });

    it('removes single item and clears entire cart via DELETE endpoints', async () => {
      const prodA = await createSellerProduct(seller1Auth.token, { price: 250, stock: 5 });
      const prodB = await createSellerProduct(seller1Auth.token, { price: 350, stock: 5 });
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });

      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prodA.id, quantity: 1 } });
      const addedB = await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prodB.id, quantity: 1 } });
      const itemA = addedB.data.items.find((i) => i.productId === prodA.id);

      const afterDel = await apiJson(`/api/cart/items/${itemA.id}`, { method: 'DELETE', token: tier1Buyer.token });
      assert.equal(afterDel.status, 200);
      assert.equal(afterDel.data.items.length, 1);

      const cleared = await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      assert.equal(cleared.status, 200);
      const emptyCart = await apiJson('/api/cart', { token: tier1Buyer.token });
      assert.equal(emptyCart.data.items.length, 0);
    });

    it('creates, lists, updates, and deletes buyer shipping addresses', async () => {
      const created = await createAddressForUser(tier1Buyer.token, { city: 'Pune', pincode: '411001' });
      const list1 = await apiJson('/api/addresses', { token: tier1Buyer.token });
      assert.equal(list1.status, 200);
      assert.ok(list1.data.some((a) => a.id === created.id && a.city === 'Pune'));

      const upd = await apiJson(`/api/addresses/${created.id}`, {
        method: 'PUT',
        token: tier1Buyer.token,
        body: {
          fullName: 'Updated Name',
          phone: '9876543210',
          pincode: '411002',
          streetAddress: 'New Street 10',
          city: 'Mumbai',
          state: 'Maharashtra',
          addressType: 'WORK',
          isDefault: true,
        },
      });
      assert.equal(upd.status, 200);
      assert.equal(upd.data.city, 'Mumbai');

      const del = await apiJson(`/api/addresses/${created.id}`, { method: 'DELETE', token: tier1Buyer.token });
      assert.equal(del.status, 200);
    });

    it('toggles wishlist on and off and reflects status in GET /api/wishlist and /check/{id}', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 899, stock: 5 });

      const toggleOn = await apiJson(`/api/wishlist/${prod.id}`, { method: 'POST', token: tier1Buyer.token });
      assert.equal(toggleOn.status, 200);
      assert.equal(toggleOn.data.inWishlist, true);

      const checkOn = await apiJson(`/api/wishlist/check/${prod.id}`, { token: tier1Buyer.token });
      assert.equal(checkOn.status, 200);
      assert.equal(checkOn.data.inWishlist, true);

      const list = await apiJson('/api/wishlist', { token: tier1Buyer.token });
      assert.equal(list.status, 200);
      assert.ok(list.data.some((p) => p.id === prod.id));

      const toggleOff = await apiJson(`/api/wishlist/${prod.id}`, { method: 'POST', token: tier1Buyer.token });
      assert.equal(toggleOff.status, 200);
      assert.equal(toggleOff.data.inWishlist, false);
    });

    it('computes cart savings accurately from originalPrice minus selling price', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 750, originalPrice: 1000, stock: 5 });
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      const res = await apiJson('/api/cart/items', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { productId: prod.id, quantity: 2 },
      });
      assert.equal(res.status, 200);
      assert.equal(Number(res.data.originalTotal), 2000);
      assert.equal(Number(res.data.discountTotal), 500);
      assert.equal(Number(res.data.savings), 500);
      assert.equal(Number(res.data.finalTotal), 1500);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
    });
  });

  // -------------------------------------------------------------------------
  // 4. Checkout, Orders, SubOrders, Cancel & Invoice (6 tests)
  // -------------------------------------------------------------------------
  describe('4. Checkout, Orders, SubOrders, Cancel & Invoice', () => {
    it('places order with Idempotency-Key, creates sub-orders & tracking, and clears cart', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 1200, originalPrice: 1500, stock: 6 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 2 } });

      const idemKey = uniqueSuffix('t1order');
      const orderRes = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        headers: { 'Idempotency-Key': idemKey },
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });
      assert.equal(orderRes.status, 200);
      const order = orderRes.data;
      assert.equal(order.orderStatus, 'PLACED');
      assert.equal(order.paymentStatus, 'PENDING');
      assert.equal(order.subOrders.length, 1);
      assert.ok(order.trackingEvents.length >= 1);

      const expected = computeExpectedOrderPricing([{ price: 1200, originalPrice: 1500, quantity: 2 }]);
      assert.equal(Number(order.finalAmount), expected.finalTotal);
      assert.equal(Number(order.taxAmount), expected.taxAmount);

      const cartAfter = await apiJson('/api/cart', { token: tier1Buyer.token });
      assert.equal(cartAfter.data.items.length, 0);

      const prodAfter = await apiJson(`/api/products/${prod.id}`);
      assert.equal(prodAfter.data.stock, 4);
    });

    it('lists buyer orders and retrieves single order and sub-orders by ID', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 650, stock: 5 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });
      const created = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });
      const orderId = created.data.id;

      const ordersRes = await apiJson('/api/orders', { token: tier1Buyer.token });
      assert.equal(ordersRes.status, 200);
      assert.ok(ordersRes.data.some((o) => o.id === orderId));

      const byId = await apiJson(`/api/orders/${orderId}`, { token: tier1Buyer.token });
      assert.equal(byId.status, 200);
      assert.equal(byId.data.id, orderId);

      const subs = await apiJson(`/api/orders/${orderId}/sub-orders`, { token: tier1Buyer.token });
      assert.equal(subs.status, 200);
      assert.ok(Array.isArray(subs.data) && subs.data.length >= 1);
    });

    it('generates and retrieves formal invoice via GET /api/orders/{id}/invoice', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 750, stock: 5 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });
      const order = (
        await apiJson('/api/orders', {
          method: 'POST',
          token: tier1Buyer.token,
          body: { addressId: addr.id, paymentMethod: 'UPI' },
        })
      ).data;

      const invRes = await apiJson(`/api/orders/${order.id}/invoice`, { token: tier1Buyer.token });
      assert.equal(invRes.status, 200);
      assert.ok(invRes.data.invoiceNumber);
      assert.equal(invRes.data.orderNumber, order.orderNumber);
      assert.equal(Number(invRes.data.finalAmount), Number(order.finalAmount));
      assert.ok(invRes.data.itemCount >= 1);
    });

    it('progresses order through strict state machine PLACED -> CONFIRMED -> SHIPPED -> OUT_FOR_DELIVERY -> DELIVERED', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 600, stock: 5 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });

      const created = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'COD' },
      });
      const orderId = created.data.id;

      for (const status of ['CONFIRMED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
        const upd = await apiJson(`/api/orders/${orderId}/status`, {
          method: 'PUT',
          token: seller1Auth.token,
          body: { status, note: `Transition to ${status}` },
        });
        assert.equal(upd.status, 200, `Failed transition to ${status}: ${upd.text}`);
        assert.equal(upd.data.orderStatus, status);
      }

      const finalOrder = await apiJson(`/api/orders/${orderId}`, { token: tier1Buyer.token });
      assert.equal(finalOrder.data.paymentStatus, 'PAID', 'COD order must become PAID on DELIVERED');
    });

    it('cancels an unshipped order with reason and restores stock', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 800, stock: 7 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 3 } });

      const orderRes = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });
      const orderId = orderRes.data.id;

      const cancelRes = await apiJson(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        token: tier1Buyer.token,
        body: { reason: 'Changed mind E2E' },
      });
      assert.equal(cancelRes.status, 200);
      assert.equal(cancelRes.data.orderStatus, 'CANCELLED');
      assert.equal(cancelRes.data.cancellationReason, 'Changed mind E2E');

      const prodAfter = await apiJson(`/api/products/${prod.id}`);
      assert.equal(prodAfter.data.stock, 7);
    });

    it('lists seller orders and all admin orders', async () => {
      const sellerOrders = await apiJson('/api/orders/seller', { token: seller1Auth.token });
      assert.equal(sellerOrders.status, 200);
      assert.ok(Array.isArray(sellerOrders.data) && sellerOrders.data.length >= 1);

      const allOrders = await apiJson('/api/orders/all?page=0&size=10', { token: adminAuth.token });
      assert.equal(allOrders.status, 200);
      assert.ok(Array.isArray(allOrders.data.content) && allOrders.data.content.length >= 1);
    });
  });

  // -------------------------------------------------------------------------
  // 5. Payments & Webhook (5 tests)
  // -------------------------------------------------------------------------
  describe('5. Payments & Webhook', () => {
    it('creates a pending payment intent with gatewayOrderId via POST /api/payments/create-intent', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 1100, stock: 5 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });

      const orderRes = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'CARD' },
      });
      const order = orderRes.data;

      const intentRes = await apiJson('/api/payments/create-intent', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { orderId: order.id, paymentMethod: 'CARD' },
      });
      assert.equal(intentRes.status, 200);
      assert.ok(intentRes.data.gatewayOrderId);
      assert.ok(intentRes.data.transactionId);
      assert.equal(intentRes.data.status, 'PENDING');
      assert.equal(Number(intentRes.data.amount), Number(order.finalAmount));
    });

    it('verifies payment using HMAC-SHA256 signature and marks order PAID & CONFIRMED', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 950, stock: 5 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });

      const orderRes = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });
      const order = orderRes.data;

      const intent = await apiJson('/api/payments/create-intent', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { orderId: order.id, paymentMethod: 'UPI' },
      });

      const txnId = intent.data.transactionId;
      const sig = intent.data.mockSignature || signHmacSha256Hex(`${intent.data.gatewayOrderId}|${txnId}`, SANDBOX_SECRET);

      const verifyRes = await apiJson('/api/payments/verify', {
        method: 'POST',
        token: tier1Buyer.token,
        headers: { 'Idempotency-Key': uniqueSuffix('t1pay') },
        body: {
          orderId: order.id,
          transactionId: txnId,
          gatewayOrderId: intent.data.gatewayOrderId,
          signature: sig,
          paymentMethod: 'UPI',
        },
      });
      assert.equal(verifyRes.status, 200, `verify failed: ${verifyRes.text}`);
      assert.equal(verifyRes.data.status, 'PAID');

      const updatedOrder = await apiJson(`/api/orders/${order.id}`, { token: tier1Buyer.token });
      assert.equal(updatedOrder.data.paymentStatus, 'PAID');
      assert.equal(updatedOrder.data.orderStatus, 'CONFIRMED');
    });

    it('processes payment.captured webhook with valid HMAC-SHA256 and exact paise amount', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 1500, stock: 5 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });

      const orderRes = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'UPI' },
      });
      const order = orderRes.data;

      const whPayload = buildWebhookPayload({
        event: 'payment.captured',
        orderId: order.id,
        amountPaise: Math.round(Number(order.finalAmount) * 100),
      });
      const whRes = await sendSignedWebhook(whPayload);
      assert.equal(whRes.status, 200, `Webhook failed: ${whRes.text}`);

      const updated = await apiJson(`/api/orders/${order.id}`, { token: tier1Buyer.token });
      assert.equal(updated.data.paymentStatus, 'PAID');
      assert.equal(updated.data.orderStatus, 'CONFIRMED');
    });

    it('processes order.paid webhook event and confirms order', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 2000, stock: 4 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });

      const orderRes = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'NET_BANKING' },
      });
      const order = orderRes.data;

      const whPayload = buildWebhookPayload({
        event: 'order.paid',
        orderId: order.id,
        amountPaise: Math.round(Number(order.finalAmount) * 100),
      });
      const whRes = await sendSignedWebhook(whPayload);
      assert.equal(whRes.status, 200);

      const updated = await apiJson(`/api/orders/${order.id}`, { token: tier1Buyer.token });
      assert.equal(updated.data.paymentStatus, 'PAID');
      assert.equal(updated.data.orderStatus, 'CONFIRMED');
    });

    it('processes payment.failed webhook event by cancelling order and restoring stock', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 700, stock: 8 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 3 } });

      const orderRes = await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'CARD' },
      });
      const order = orderRes.data;

      const whPayload = buildWebhookPayload({
        event: 'payment.failed',
        orderId: order.id,
        amountPaise: Math.round(Number(order.finalAmount) * 100),
      });
      const whRes = await sendSignedWebhook(whPayload);
      assert.equal(whRes.status, 200);

      const updated = await apiJson(`/api/orders/${order.id}`, { token: tier1Buyer.token });
      assert.equal(updated.data.paymentStatus, 'FAILED');
      assert.equal(updated.data.orderStatus, 'CANCELLED');

      const prodAfter = await apiJson(`/api/products/${prod.id}`);
      assert.equal(prodAfter.data.stock, 8);
    });
  });

  // -------------------------------------------------------------------------
  // 6. Reviews & Notifications (5 tests)
  // -------------------------------------------------------------------------
  describe('6. Reviews & Notifications', () => {
    it('reads product reviews publicly without authentication', async () => {
      const list = await apiJson('/api/products?size=1');
      const prodId = list.data.content[0].id;
      const res = await apiJson(`/api/products/${prodId}/reviews`);
      assert.equal(res.status, 200);
      assert.ok(Array.isArray(res.data));
    });

    it('submits a buyer review and updates product rating and reviewCount', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 550, stock: 5 });
      const postRes = await apiJson(`/api/products/${prod.id}/reviews`, {
        method: 'POST',
        token: tier1Buyer.token,
        body: { rating: 5, title: 'Great quality', comment: 'Works seamlessly in E2E' },
      });
      assert.equal(postRes.status, 200);
      assert.equal(postRes.data.rating, 5);

      const reviewsRes = await apiJson(`/api/products/${prod.id}/reviews`);
      assert.equal(reviewsRes.status, 200);
      assert.equal(reviewsRes.data.length, 1);

      const prodAfter = await apiJson(`/api/products/${prod.id}`);
      assert.equal(prodAfter.data.reviewCount, 1);
      assert.equal(prodAfter.data.rating, 5);
    });

    it('lists buyer notifications and unread count', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 520, stock: 5 });
      const addr = await createAddressForUser(tier1Buyer.token);
      await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
      await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });
      await apiJson('/api/orders', {
        method: 'POST',
        token: tier1Buyer.token,
        body: { addressId: addr.id, paymentMethod: 'COD' },
      });

      const list = await apiJson('/api/notifications', { token: tier1Buyer.token });
      assert.equal(list.status, 200);
      assert.ok(Array.isArray(list.data) && list.data.length >= 1);

      const unread = await apiJson('/api/notifications/unread-count', { token: tier1Buyer.token });
      assert.equal(unread.status, 200);
      assert.ok(unread.data.unreadCount >= 1);
    });

    it('marks a single notification as read and decrements unread count', async () => {
      let beforeList = await apiJson('/api/notifications', { token: tier1Buyer.token });
      let unreadItem = beforeList.data.find((n) => !n.read);
      if (!unreadItem) {
        const prod = await createSellerProduct(seller1Auth.token, { price: 520, stock: 5 });
        const addr = await createAddressForUser(tier1Buyer.token);
        await apiJson('/api/cart/clear', { method: 'DELETE', token: tier1Buyer.token });
        await apiJson('/api/cart/items', { method: 'POST', token: tier1Buyer.token, body: { productId: prod.id, quantity: 1 } });
        await apiJson('/api/orders', {
          method: 'POST',
          token: tier1Buyer.token,
          body: { addressId: addr.id, paymentMethod: 'COD' },
        });
        beforeList = await apiJson('/api/notifications', { token: tier1Buyer.token });
        unreadItem = beforeList.data.find((n) => !n.read);
      }
      assert.ok(unreadItem, 'Expected at least one unread notification');
      const beforeUnread = (await apiJson('/api/notifications/unread-count', { token: tier1Buyer.token })).data.unreadCount;

      const markRes = await apiJson(`/api/notifications/${unreadItem.id}/read`, {
        method: 'PUT',
        token: tier1Buyer.token,
      });
      assert.equal(markRes.status, 200);

      const afterUnread = (await apiJson('/api/notifications/unread-count', { token: tier1Buyer.token })).data.unreadCount;
      assert.equal(afterUnread, beforeUnread - 1);
    });

    it('marks all notifications as read via PUT /api/notifications/read-all', async () => {
      const res = await apiJson('/api/notifications/read-all', {
        method: 'PUT',
        token: tier1Buyer.token,
      });
      assert.equal(res.status, 200);
      const unread = await apiJson('/api/notifications/unread-count', { token: tier1Buyer.token });
      assert.equal(unread.data.unreadCount, 0);
    });
  });

  // -------------------------------------------------------------------------
  // 7. Seller Portal, Products & Upload (5 tests)
  // -------------------------------------------------------------------------
  describe('7. Seller Portal, Products & Upload', () => {
    it('retrieves seller dashboard analytics via GET /api/seller/dashboard', async () => {
      const res = await apiJson('/api/seller/dashboard', { token: seller1Auth.token });
      assert.equal(res.status, 200);
      assert.ok(typeof res.data.totalProducts === 'number');
      assert.ok(typeof res.data.totalOrders === 'number');
    });

    it('creates and lists seller products via POST & GET /api/seller/products', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { title: `Seller Listed ${uniqueSuffix('sp')}` });
      const list = await apiJson('/api/seller/products', { token: seller1Auth.token });
      assert.equal(list.status, 200);
      assert.ok(list.data.some((p) => p.id === prod.id));
    });

    it('updates seller product metadata and stock using UpdateStockRequest { stock: N }', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 1000, stock: 5 });
      const upd = await apiJson(`/api/seller/products/${prod.id}`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: {
          title: `${prod.title} V2`,
          description: 'Updated description',
          brand: prod.brand,
          price: 900,
          originalPrice: 1200,
          stock: 8,
          categoryId: defaultCategoryId,
        },
      });
      assert.equal(upd.status, 200);
      assert.equal(Number(upd.data.price), 900);

      const stockRes = await apiJson(`/api/seller/products/${prod.id}/stock`, {
        method: 'PUT',
        token: seller1Auth.token,
        body: { stock: 42 },
      });
      assert.equal(stockRes.status, 200);
      assert.equal(stockRes.data.stock, 42);
    });

    it('deletes a seller-owned product via DELETE /api/seller/products/{id}', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { stock: 3 });
      const del = await apiJson(`/api/seller/products/${prod.id}`, {
        method: 'DELETE',
        token: seller1Auth.token,
      });
      assert.equal(del.status, 200);

      const getAfter = await apiJson(`/api/products/${prod.id}`);
      assert.equal(getAfter.status, 404);
    });

    it('uploads valid PNG & JPEG images via POST /api/seller/upload and serves them at /uploads/**', async () => {
      const pngBuf = createValidPngBuffer();
      const upPng = await apiMultipart('/api/seller/upload', {
        token: seller1Auth.token,
        buffer: pngBuf,
        filename: 'product-photo.png',
        mimeType: 'image/png',
      });
      assert.equal(upPng.status, 200, `PNG upload failed: ${upPng.text}`);
      assert.ok(upPng.data.imageUrl.startsWith('/uploads/'));

      const fetched = await fetch(`${apiRawUrlBase()}${upPng.data.imageUrl}`);
      assert.equal(fetched.status, 200);
      const bytes = Buffer.from(await fetched.arrayBuffer());
      assert.equal(bytes.subarray(0, 4).toString('hex'), '89504e47');

      const jpgBuf = createValidJpegBuffer();
      const upJpg = await apiMultipart('/api/seller/upload', {
        token: seller1Auth.token,
        buffer: jpgBuf,
        filename: 'product-photo.jpg',
        mimeType: 'image/jpeg',
      });
      assert.equal(upJpg.status, 200);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Admin Dashboard, Users, Audit, Inventory & Deals (6 tests)
  // -------------------------------------------------------------------------
  describe('8. Admin Dashboard, Users, Audit, Inventory & Deals', () => {
    it('retrieves admin dashboard metrics and JDBC sales analytics report', async () => {
      const dash = await apiJson('/api/admin/dashboard', { token: adminAuth.token });
      assert.equal(dash.status, 200);
      assert.ok(dash.data.totalUsers >= 4);
      assert.ok(dash.data.totalProducts >= 30);

      const jdbc = await apiJson('/api/admin/reports/jdbc-sales-summary?topLimit=5', { token: adminAuth.token });
      assert.equal(jdbc.status, 200);
      assert.ok(typeof jdbc.data.totalOrders === 'number');
      assert.ok(Array.isArray(jdbc.data.topSellingProducts));
    });

    it('lists platform users and updates user role via PUT /api/admin/users/{id}/role', async () => {
      const targetUser = await registerUniqueUser({ role: 'BUYER', prefix: 't1role' });
      const users = await apiJson('/api/admin/users', { token: adminAuth.token });
      assert.equal(users.status, 200);
      assert.ok(users.data.some((u) => u.email === targetUser.email));

      const promoted = await apiJson(`/api/admin/users/${targetUser.id}/role`, {
        method: 'PUT',
        token: adminAuth.token,
        body: { role: 'SELLER' },
      });
      assert.equal(promoted.status, 200);
      assert.equal(promoted.data.role, 'SELLER');
    });

    it('toggles user active status via PUT /api/admin/users/{id}/toggle-active', async () => {
      const targetUser = await registerUniqueUser({ role: 'BUYER', prefix: 't1toggle' });
      const deactivated = await apiJson(`/api/admin/users/${targetUser.id}/toggle-active`, {
        method: 'PUT',
        token: adminAuth.token,
      });
      assert.equal(deactivated.status, 200);
      assert.equal(deactivated.data.active, false);

      const reactivated = await apiJson(`/api/admin/users/${targetUser.id}/toggle-active`, {
        method: 'PUT',
        token: adminAuth.token,
      });
      assert.equal(reactivated.status, 200);
      assert.equal(reactivated.data.active, true);
    });

    it('retrieves security and business audit logs via GET /api/admin/audit-logs', async () => {
      const res = await apiJson('/api/admin/audit-logs', { token: adminAuth.token });
      assert.equal(res.status, 200);
      assert.ok(Array.isArray(res.data) && res.data.length > 0);
      assert.ok(res.data[0].action);
      assert.ok(res.data[0].timestamp);
    });

    it('queries low-stock inventory, restocks manually, and updates catalog curation flags', async () => {
      const lowProd = await createSellerProduct(seller1Auth.token, { price: 999, stock: 2 });
      const lowList = await apiJson('/api/admin/inventory/low-stock?threshold=10', { token: adminAuth.token });
      assert.equal(lowList.status, 200);
      assert.ok(lowList.data.some((p) => p.id === lowProd.id));

      const restock = await apiJson(`/api/admin/inventory/${lowProd.id}/stock`, {
        method: 'PUT',
        token: adminAuth.token,
        body: { stock: 25 },
      });
      assert.equal(restock.status, 200);
      assert.equal(restock.data.stock, 25);

      const flags = await apiJson(`/api/admin/catalog/${lowProd.id}/flags`, {
        method: 'PUT',
        token: adminAuth.token,
        body: { featured: true, dealOfTheDay: false, topOffer: true },
      });
      assert.equal(flags.status, 200);
      assert.equal(flags.data.featured, true);
      assert.equal(flags.data.topOffer, true);
    });

    it('creates, lists, toggles, and deletes a flash deal via /api/admin/deals', async () => {
      const prod = await createSellerProduct(seller1Auth.token, { price: 2000, originalPrice: 2500, stock: 10 });
      const created = await apiJson('/api/admin/deals', {
        method: 'POST',
        token: adminAuth.token,
        body: {
          productId: prod.id,
          dealPrice: 1499,
          originalPrice: 2500,
          stockLimit: 5,
        },
      });
      assert.equal(created.status, 200);
      const dealId = created.data.id;
      assert.equal(Number(created.data.dealPrice), 1499);

      const list = await apiJson('/api/admin/deals', { token: adminAuth.token });
      assert.equal(list.status, 200);
      assert.ok(list.data.some((d) => d.id === dealId));

      const toggled = await apiJson(`/api/admin/deals/${dealId}/toggle`, {
        method: 'PUT',
        token: adminAuth.token,
      });
      assert.equal(toggled.status, 200);
      assert.equal(toggled.data.active, false);

      const del = await apiJson(`/api/admin/deals/${dealId}`, {
        method: 'DELETE',
        token: adminAuth.token,
      });
      assert.equal(del.status, 200);
    });
  });

  // -------------------------------------------------------------------------
  // 9. Security Headers, CORS & Frontend Bundle (5 tests)
  // -------------------------------------------------------------------------
  describe('9. Security Headers, CORS & Frontend Bundle', () => {
    it('includes X-Content-Type-Options, X-Frame-Options, Referrer-Policy, and Content-Security-Policy headers on API responses', async () => {
      const res = await apiRaw('/api/products?size=1');
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(['SAMEORIGIN', 'DENY'].includes(res.headers.get('x-frame-options')));
      assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      assert.ok(res.headers.get('content-security-policy'), 'Content-Security-Policy header must be present');
    });

    it('enforces configured CORS origins and blocks unconfigured origins', async () => {
      const allowed = await apiRaw('/api/products', {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:5173',
          'Access-Control-Request-Method': 'GET',
        },
      });
      assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');

      const blocked = await apiRaw('/api/products', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://evil-attacker.example.com',
          'Access-Control-Request-Method': 'GET',
        },
      });
      assert.notEqual(blocked.headers.get('access-control-allow-origin'), 'https://evil-attacker.example.com');
    });

    it('never leaks stack traces or raw passwords in error or user responses', async () => {
      const errRes = await apiJson('/api/products/99999999');
      assert.equal(errRes.status, 404);
      assert.equal(errRes.text.includes('java.lang.'), false);
      assert.equal(errRes.text.includes('at com.shopkart.'), false);

      const users = await apiJson('/api/admin/users', { token: adminAuth.token });
      for (const u of users.data) {
        assert.equal(u.password, undefined);
      }
    });

    it('protects authenticated routes with 401 when unauthenticated', async () => {
      for (const route of ['/api/cart', '/api/orders', '/api/addresses', '/api/wishlist', '/api/notifications']) {
        const res = await apiRaw(route);
        assert.equal(res.status, 401, `Expected 401 for unauthenticated ${route}, got ${res.status}`);
      }
    });

    it('verifies built frontend bundle (when frontend/dist exists) for viewport, tokens & asset integrity', async () => {
      const indexHtmlPath = path.join(FRONTEND_DIST_DIR, 'index.html');
      if (!fs.existsSync(indexHtmlPath)) {
        // Frontend dist not built yet (e.g., running backend-only in parallel track) — assert graceful skip check
        assert.ok(true, 'frontend/dist not present during backend-only check');
        return;
      }

      const html = fs.readFileSync(indexHtmlPath, 'utf8');
      assert.ok(html.includes('name="viewport"'), 'Built index.html must include responsive viewport meta tag');
      assert.ok(html.includes('width=device-width'), 'Viewport meta must specify width=device-width');

      const assetRefs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      assert.ok(assetRefs.length > 0, 'Built index.html must reference Vite /assets/ bundles');
      for (const ref of assetRefs) {
        const diskPath = path.join(FRONTEND_DIST_DIR, ref.replace(/^\//, ''));
        assert.ok(fs.existsSync(diskPath), `Missing built frontend asset: ${ref}`);
      }

      const cssFiles = assetRefs.filter((r) => r.endsWith('.css'));
      assert.ok(cssFiles.length > 0, 'Built bundle must include at least one CSS stylesheet');
      const cssText = cssFiles
        .map((r) => fs.readFileSync(path.join(FRONTEND_DIST_DIR, r.replace(/^\//, '')), 'utf8'))
        .join('\n');
      assert.ok(cssText.includes('--color-sk-navy'), 'Built CSS must include --color-sk-navy token');
      assert.ok(cssText.includes('--color-sk-orange'), 'Built CSS must include --color-sk-orange token');

      if (FRONTEND_URL) {
        const liveRes = await fetch(FRONTEND_URL);
        assert.equal(liveRes.status, 200);
        const liveHtml = await liveRes.text();
        assert.ok(liveHtml.includes('<div id="root">'));
      }
    });
  });
});

function apiRawUrlBase() {
  return (process.env.E2E_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '');
}
