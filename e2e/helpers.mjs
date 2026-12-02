import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '..');
export const FRONTEND_DIST_DIR = path.join(REPO_ROOT, 'frontend', 'dist');

export const BASE_URL = (process.env.E2E_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '');
export const FRONTEND_URL = (process.env.E2E_FRONTEND_URL || '').replace(/\/+$/, '');

export const JWT_SECRET =
  process.env.E2E_JWT_SECRET ||
  'ShopKartE2ETestSigningKeyWithHighEntropyHex9f8e7d6c5b4a3210fedcba';

export const SANDBOX_SECRET =
  process.env.E2E_SANDBOX_SECRET ||
  'e2e_sandbox_secret_9a8b7c6d5e4f3a2b1c0d';

export const WEBHOOK_SECRET =
  process.env.E2E_WEBHOOK_SECRET ||
  'e2e_webhook_secret_1f2e3d4c5b6a79887766';

export const SEEDED_ACCOUNTS = {
  admin: { email: 'admin@shopkart.com', password: 'admin123', role: 'ADMIN' },
  seller1: { email: 'seller@shopkart.com', password: 'seller123', role: 'SELLER' },
  seller2: { email: 'fashionhub@shopkart.com', password: 'seller123', role: 'SELLER' },
  buyer: { email: 'buyer@shopkart.com', password: 'buyer123', role: 'BUYER' },
};

const memoryTokenCache = new Map();
let uniqueSeq = 0;

export function uniqueSuffix(prefix = 'e2e') {
  uniqueSeq += 1;
  return `${prefix}_${Date.now()}_${process.pid}_${uniqueSeq}_${crypto.randomBytes(3).toString('hex')}`;
}

export function signHmacSha256Hex(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function createJwtToken({
  sub = 'buyer@shopkart.com',
  id = 4,
  name = 'Test User',
  role = 'BUYER',
  expOffsetSeconds = 3600,
  secret = JWT_SECRET,
} = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      id,
      name,
      role,
      iat: nowSec - 10,
      exp: nowSec + expOffsetSeconds,
    })
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', Buffer.from(secret, 'utf8')).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

export async function apiRaw(endpoint, { method = 'GET', headers = {}, body, timeoutMs = 15000 } = {}) {
  const url = endpoint.startsWith('http') ? endpoint : `${BASE_URL}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers,
      body,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return {
      status: res.status,
      ok: res.ok,
      headers: res.headers,
      text,
      json,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function apiJson(
  endpoint,
  { method = 'GET', token, body, headers = {}, timeoutMs = 15000 } = {}
) {
  const reqHeaders = {
    Accept: 'application/json',
    ...headers,
  };
  if (token) {
    reqHeaders['Authorization'] = `Bearer ${token}`;
  }
  let serializedBody;
  if (body !== undefined) {
    reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
    serializedBody = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await apiRaw(endpoint, { method, headers: reqHeaders, body: serializedBody, timeoutMs });
  return {
    ...res,
    data: res.json?.data !== undefined ? res.json.data : null,
    message: res.json?.message ?? null,
    success: res.json?.success ?? null,
  };
}

export async function apiMultipart(
  endpoint,
  { token, fieldName = 'file', buffer, filename = 'test.png', mimeType = 'image/png', timeoutMs = 15000 } = {}
) {
  const form = new FormData();
  const blob = new Blob([buffer], { type: mimeType });
  form.append(fieldName, blob, filename);

  const reqHeaders = { Accept: 'application/json' };
  if (token) {
    reqHeaders['Authorization'] = `Bearer ${token}`;
  }

  const res = await apiRaw(endpoint, {
    method: 'POST',
    headers: reqHeaders,
    body: form,
    timeoutMs,
  });
  return {
    ...res,
    data: res.json?.data !== undefined ? res.json.data : null,
    message: res.json?.message ?? null,
    success: res.json?.success ?? null,
  };
}

function readTokenCacheFile() {
  const cachePath = process.env.SHOPKART_E2E_TOKEN_CACHE;
  if (!cachePath || !fs.existsSync(cachePath)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } catch {
    return {};
  }
}

function writeTokenCacheFile(cacheObj) {
  const cachePath = process.env.SHOPKART_E2E_TOKEN_CACHE;
  if (!cachePath) {
    return;
  }
  fs.writeFileSync(cachePath, JSON.stringify(cacheObj, null, 2), 'utf8');
}

export async function loginAccount(email, password) {
  const res = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200, `Login failed for ${email}: status=${res.status}, body=${res.text}`);
  assert.equal(res.success, true, `Login response success should be true for ${email}`);
  assert.ok(res.data?.token, `Login must return JWT token for ${email}`);
  return res.data;
}

export async function loginSeeded(accountKey) {
  if (memoryTokenCache.has(accountKey)) {
    return memoryTokenCache.get(accountKey);
  }
  const fileCache = readTokenCacheFile();
  if (fileCache[accountKey]) {
    memoryTokenCache.set(accountKey, fileCache[accountKey]);
    return fileCache[accountKey];
  }

  const creds = SEEDED_ACCOUNTS[accountKey];
  assert.ok(creds, `Unknown seeded account key: ${accountKey}`);
  const authData = await loginAccount(creds.email, creds.password);
  memoryTokenCache.set(accountKey, authData);
  fileCache[accountKey] = authData;
  writeTokenCacheFile(fileCache);
  return authData;
}

export async function registerUniqueUser({
  role = 'BUYER',
  prefix = 'e2euser',
  name,
  phone = '9876543210',
  password = 'TestUser#123',
  storeName,
  storeDescription,
} = {}) {
  const id = uniqueSuffix(prefix);
  const email = `${id}@shopkart-e2e.test`;
  const body = {
    name: name || `E2E ${role} ${id.slice(-6)}`,
    email,
    password,
    phone,
    role,
  };
  if (role === 'SELLER') {
    body.storeName = storeName || `Store ${id.slice(-6)}`;
    body.storeDescription = storeDescription || 'Automated E2E test store';
  }
  const res = await apiJson('/api/auth/register', { method: 'POST', body });
  assert.equal(res.status, 200, `Register failed for ${email}: status=${res.status}, body=${res.text}`);
  assert.equal(res.success, true);
  assert.ok(res.data?.token, 'Registration must return JWT token');
  return { ...res.data, password };
}

export async function createAddressForUser(token, overrides = {}) {
  const payload = {
    fullName: 'E2E Test Buyer',
    phone: '9876543210',
    pincode: '560103',
    streetAddress: '42 Outer Ring Road, Bellandur',
    city: 'Bengaluru',
    state: 'Karnataka',
    landmark: 'Near Tech Park',
    addressType: 'HOME',
    isDefault: true,
    ...overrides,
  };
  const res = await apiJson('/api/addresses', { method: 'POST', token, body: payload });
  assert.equal(res.status, 200, `Create address failed: status=${res.status}, body=${res.text}`);
  assert.ok(res.data?.id, 'Created address must have an id');
  return res.data;
}

export async function getDefaultCategoryId() {
  const res = await apiJson('/api/categories');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.data) && res.data.length > 0, 'Categories list must not be empty');
  return res.data[0].id;
}

export async function createSellerProduct(
  sellerToken,
  {
    title,
    brand = 'E2EBrand',
    price = 1000,
    originalPrice = 1200,
    stock = 10,
    categoryId,
    sku,
    featured = false,
    dealOfTheDay = false,
    topOffer = false,
    imageUrls = ['https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&q=80'],
  } = {}
) {
  const catId = categoryId ?? (await getDefaultCategoryId());
  const tag = uniqueSuffix('prod');
  const payload = {
    title: title || `E2E Test Product ${tag}`,
    description: 'Automated E2E verification product',
    brand,
    price,
    originalPrice,
    stock,
    sku: sku || `SKU-${tag.toUpperCase()}`.slice(0, 60),
    categoryId: catId,
    specifications: 'Color: Black\nWarranty: 1 Year',
    imageUrls,
    featured,
    dealOfTheDay,
    topOffer,
  };
  const res = await apiJson('/api/seller/products', {
    method: 'POST',
    token: sellerToken,
    body: payload,
  });
  assert.equal(res.status, 200, `Create seller product failed: status=${res.status}, body=${res.text}`);
  assert.ok(res.data?.id, 'Created product must have id');
  return res.data;
}

export function buildWebhookPayload({ eventId, event, orderId, paymentId, amountPaise }) {
  return JSON.stringify({
    id: eventId || `evt_${uniqueSuffix('wh')}`,
    event,
    payload: {
      payment: {
        entity: {
          id: paymentId || `pay_${uniqueSuffix('rzp')}`,
          amount: amountPaise,
          currency: 'INR',
          notes: {
            orderId: String(orderId),
          },
        },
      },
    },
  });
}

export async function sendSignedWebhook(payloadStr, secret = WEBHOOK_SECRET) {
  const signature = signHmacSha256Hex(payloadStr, secret);
  return apiRaw('/api/payments/webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': signature,
    },
    body: payloadStr,
  });
}

export function createValidPngBuffer() {
  // Minimal valid 1x1 transparent PNG
  return Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
      '0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
}

export function createValidJpegBuffer() {
  // Valid JPEG SOI + APP0 header + EOI
  return Buffer.from(
    'ffd8ffe000104a46494600010101004800480000ffdb004300' +
      '0302020302020303030304030304050805050404050a070706' +
      '080c0a0c0c0b0a0b0b0d0e12100d0e110e0b0b101610111314' +
      '1515150c0f171816141812141514ffd9',
    'hex'
  );
}

export function computeExpectedOrderPricing(items, { taxRate = 0.18, taxInclusive = true } = {}) {
  let originalTotal = 0;
  let finalSubtotal = 0;
  for (const item of items) {
    const unitPrice = Number(item.price);
    const unitOrig = Number(item.originalPrice ?? item.price);
    const qty = Number(item.quantity);
    originalTotal += unitOrig * qty;
    finalSubtotal += unitPrice * qty;
  }
  const discountTotal = Math.max(0, originalTotal - finalSubtotal);
  const deliveryFee = finalSubtotal > 0 && finalSubtotal < 500 ? 40 : 0;
  let taxAmount = 0;
  let finalTotal = finalSubtotal + deliveryFee;
  if (taxRate > 0) {
    if (taxInclusive) {
      taxAmount = Math.round(((finalSubtotal * taxRate) / (1 + taxRate)) * 100) / 100;
    } else {
      taxAmount = Math.round(finalSubtotal * taxRate * 100) / 100;
      finalTotal = finalSubtotal + deliveryFee + taxAmount;
    }
  }
  return {
    originalTotal: Math.round(originalTotal * 100) / 100,
    discountTotal: Math.round(discountTotal * 100) / 100,
    deliveryFee,
    taxAmount,
    finalTotal: Math.round(finalTotal * 100) / 100,
  };
}
