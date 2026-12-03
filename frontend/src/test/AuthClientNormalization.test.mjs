import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendSrcDir = path.resolve(__dirname, '..');

function createStorageMock(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
  };
}

function createWindowMock() {
  const events = [];
  return {
    events,
    dispatchEvent(evt) {
      events.push(evt);
      return true;
    },
  };
}

function jsonResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name) => (name.toLowerCase() === 'content-type' ? 'application/json' : null),
    },
    json: async () => body,
  };
}

test('client.js strips stale Authorization headers on /auth/login and /auth/register while keeping them on authenticated endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;
  const originalCustomEvent = globalThis.CustomEvent;

  const captured = [];
  globalThis.localStorage = createStorageMock({ shopkart_token: 'stale-jwt-token' });
  globalThis.window = createWindowMock();
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.fetch = async (url, config) => {
    captured.push({ url, headers: config.headers });
    return jsonResponse(200, { success: true, data: { token: 'fresh-jwt', id: 1, name: 'Test', email: 'u@gmail.com', role: 'BUYER' } });
  };

  try {
    const { api } = await import(`../api/client.js?cachebust=${Date.now()}`);

    await api.login({ email: 'u@gmail.com', password: 'secret' });
    assert.strictEqual(captured[0].headers.Authorization, undefined, '/auth/login must not send Authorization');
    assert.strictEqual(captured[0].headers.authorization, undefined);

    await api.register({ name: 'Test', email: 'u@gmail.com', password: 'secret' });
    assert.strictEqual(captured[1].headers.Authorization, undefined, '/auth/register must not send Authorization');

    await api.getMe();
    assert.strictEqual(captured[2].headers.Authorization, 'Bearer stale-jwt-token', '/auth/me must send Authorization');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalStorage;
    globalThis.window = originalWindow;
    globalThis.CustomEvent = originalCustomEvent;
  }
});

test('client.js scopes 401 session-expired eviction to authenticated endpoints and normalizes 401/409/5xx messages', async () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;
  const originalCustomEvent = globalThis.CustomEvent;

  let nextResponse = null;
  globalThis.localStorage = createStorageMock({ shopkart_token: 'existing-token', shopkart_user: '{"id":1}' });
  const winMock = createWindowMock();
  globalThis.window = winMock;
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.fetch = async () => nextResponse;

  try {
    const { api } = await import(`../api/client.js?cachebust=${Date.now() + 1}`);

    // 1. 401 on /auth/login -> "Invalid email or password", NO auth_expired, keeps existing storage intact
    nextResponse = jsonResponse(401, { success: false, message: 'Authentication failed: Invalid credentials or session expired' });
    await assert.rejects(
      () => api.login({ email: 'u@gmail.com', password: 'wrong' }),
      (err) => {
        assert.strictEqual(err.status, 401);
        assert.strictEqual(err.message, 'Invalid email or password');
        assert.ok(!/session expired/i.test(err.message));
        return true;
      }
    );
    assert.strictEqual(winMock.events.length, 0, '401 on /auth/login must NOT dispatch shopkart:auth_expired');
    assert.strictEqual(globalThis.localStorage.getItem('shopkart_token'), 'existing-token');

    // 2. Duplicate email 400 or 409 on /auth/register -> EMAIL_EXISTS
    nextResponse = jsonResponse(400, { success: false, message: 'Email is already registered: u@gmail.com' });
    await assert.rejects(
      () => api.register({ name: 'U', email: 'u@gmail.com', password: 'Password@1' }),
      (err) => {
        assert.strictEqual(err.code, 'EMAIL_EXISTS');
        assert.ok(err.message.includes('already exists'));
        return true;
      }
    );
    assert.strictEqual(winMock.events.length, 0, '400/409 on /auth/register must NOT dispatch shopkart:auth_expired');

    // 3. 500 server error -> Service unavailable (never "Invalid credentials")
    nextResponse = jsonResponse(500, { success: false, message: 'Internal DB error' });
    await assert.rejects(
      () => api.login({ email: 'u@gmail.com', password: 'Password@1' }),
      (err) => {
        assert.strictEqual(err.status, 500);
        assert.ok(err.message.includes('Service temporarily unavailable'));
        assert.ok(!/invalid/i.test(err.message));
        return true;
      }
    );

    // 4. 401 on /auth/me -> clears token and dispatches shopkart:auth_expired
    nextResponse = jsonResponse(401, { success: false, message: 'Unauthorized' });
    await assert.rejects(
      () => api.getMe(),
      (err) => {
        assert.strictEqual(err.status, 401);
        assert.ok(err.message.includes('session has expired'));
        return true;
      }
    );
    assert.strictEqual(winMock.events.length, 1);
    assert.strictEqual(winMock.events[0].type, 'shopkart:auth_expired');
    assert.strictEqual(globalThis.localStorage.getItem('shopkart_token'), null);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalStorage;
    globalThis.window = originalWindow;
    globalThis.CustomEvent = originalCustomEvent;
  }
});

test('AuthContext silently clears failed session rehydration and LoginModal auto-clears errors with non-overlapping spacing', () => {
  const authContextSrc = fs.readFileSync(path.resolve(frontendSrcDir, 'context/AuthContext.jsx'), 'utf8');
  const loginModalSrc = fs.readFileSync(path.resolve(frontendSrcDir, 'components/LoginModal.jsx'), 'utf8');

  assert.ok(!authContextSrc.includes("console.error('Failed to restore session:'"), 'AuthContext must not emit console.error on invalid startup token');
  assert.ok(loginModalSrc.includes('pt-11 sm:p-7 sm:pt-12'), 'LoginModal right form container must reserve top clearance for the × close button');
  assert.ok(loginModalSrc.includes("if (error) {\n      setError('');") || loginModalSrc.includes("if (error) {\r\n      setError('');"), 'LoginModal handleFieldChange must auto-clear stale error banner');
  assert.ok(loginModalSrc.includes('animate-spin'), 'LoginModal submit button must show loading spinner');
  assert.ok(loginModalSrc.includes('emailExistsConflict'), 'LoginModal must offer clickable Log in instead prompt on duplicate email');
  assert.ok(loginModalSrc.includes('invalidCredentialsPrompt'), 'LoginModal must offer clickable Create an account instead prompt on invalid login credentials');
});
