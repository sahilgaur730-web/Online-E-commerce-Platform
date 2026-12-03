import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createJiti } from '../../node_modules/jiti/lib/jiti.cjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendSrcDir = path.resolve(__dirname, '..');

const loginModalPath = path.resolve(frontendSrcDir, 'components/LoginModal.jsx');
const loginModalSrc = fs.readFileSync(loginModalPath, 'utf8');
const navbarSrc = fs.readFileSync(path.resolve(frontendSrcDir, 'components/Navbar.jsx'), 'utf8');
const authContextSrc = fs.readFileSync(path.resolve(frontendSrcDir, 'context/AuthContext.jsx'), 'utf8');

function renderLoginModal(mode) {
  const jiti = createJiti(path.resolve(frontendSrcDir, 'App.jsx'), {
    jsx: true,
    extensions: ['.js', '.jsx', '.mjs', '.cjs', '.json'],
    fsCache: false,
  });
  const React = jiti('react');
  const ReactDOMServer = jiti('react-dom/server');
  const { AuthProvider } = jiti(path.resolve(frontendSrcDir, 'context/AuthContext.jsx'));
  const { LoginModal } = jiti(loginModalPath);

  return ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      null,
      React.createElement(LoginModal, {
        isOpen: true,
        onClose: () => {},
        initialMode: mode,
      })
    )
  );
}

test('LoginModal SSR renders accessible dialog, SECURE badge, Show/Hide toggle, Forgot Password, and TLS transport note in login mode', () => {
  const html = renderLoginModal('login');
  assert.ok(html.includes('role="dialog"'), 'Must render role="dialog"');
  assert.ok(html.includes('aria-modal="true"'), 'Must render aria-modal="true"');
  assert.ok(html.includes('aria-labelledby="login-modal-title"'), 'Must wire aria-labelledby');
  assert.ok(html.includes('SECURE'), 'Must render SECURE badge next to Login title');
  assert.ok(html.includes('Forgot Password?'), 'Must render Forgot Password? button in login mode');
  assert.ok(html.includes('id="auth-email"'), 'Must render #auth-email');
  assert.ok(html.includes('autoComplete="username"') || html.includes('autocomplete="username"'), 'Must set autocomplete="username"');
  assert.ok(html.includes('id="auth-password"'), 'Must render #auth-password');
  assert.ok(html.includes('type="password"'), 'Password must default to masked type="password"');
  assert.ok(html.includes('autoComplete="current-password"') || html.includes('autocomplete="current-password"'), 'Must set autocomplete="current-password"');
  assert.ok(html.includes('aria-label="Show password"'), 'Must render dynamic Show password aria-label');
  assert.ok(html.includes('aria-pressed="false"'), 'Must expose aria-pressed="false" when masked');
  assert.ok(html.includes('Secured with HTTPS / TLS encrypted transport'), 'Must render accurate HTTPS/TLS transport note');
  assert.ok(!html.includes('256-bit encryption'), 'Must NOT falsely claim 256-bit encryption in frontend JS');
  assert.ok(html.includes('New to ShopKart? Create an account'), 'Must render account creation switcher');
});

test('LoginModal SSR renders signup fields, confirm password toggle, and new-password autocomplete in register and seller_reg modes', () => {
  const regHtml = renderLoginModal('register');
  assert.ok(regHtml.includes('id="auth-name"'), 'Register mode must render #auth-name');
  assert.ok(regHtml.includes('id="auth-phone"'), 'Register mode must render #auth-phone');
  assert.ok(regHtml.includes('id="auth-confirm-password"'), 'Register mode must render #auth-confirm-password');
  assert.ok(regHtml.includes('aria-label="Show confirm password"'), 'Register mode must render confirm password visibility toggle');
  assert.ok(regHtml.includes('autocomplete="new-password"') || regHtml.includes('autoComplete="new-password"'), 'Register mode must set autocomplete="new-password"');
  assert.ok(!regHtml.includes('Forgot Password?'), 'Forgot Password? should only appear in login mode');
  assert.ok(!regHtml.includes('id="auth-store-name"'), 'Register mode must not render seller store name field');

  const sellerHtml = renderLoginModal('seller_reg');
  assert.ok(sellerHtml.includes('id="auth-store-name"'), 'Seller mode must render #auth-store-name');
  assert.ok(sellerHtml.includes('Register as Seller'), 'Seller mode must render Register as Seller submit CTA');
});

test('LoginModal enforces noValidate, synchronous double-submit guard, Escape/focusTrap, and zero unsafe DOM/dialog patterns', () => {
  assert.ok(loginModalSrc.includes('noValidate'), 'Form must set noValidate for custom accessible validation');
  assert.ok(loginModalSrc.includes('submittingRef.current'), 'handleSubmit must guard against synchronous double-submit');
  assert.ok(loginModalSrc.includes('disabled={loading}'), 'Submit and demo buttons must disable while loading');
  assert.ok(loginModalSrc.includes('trapFocusInContainer'), 'Modal must trap keyboard Tab focus');
  assert.ok(loginModalSrc.includes('restoreFocusIfConnected'), 'Modal must restore focus on close');
  assert.ok(!loginModalSrc.includes('dangerouslySetInnerHTML'), 'Must not use dangerouslySetInnerHTML');
  assert.ok(!/\b(?:alert|confirm|prompt)\s*\(/.test(loginModalSrc), 'Must not call native alert/confirm/prompt');
  assert.ok(!/(?:bg|text|border|fill|stroke|ring)-\[#[0-9a-fA-F]+\]/.test(loginModalSrc), 'Must not use arbitrary Tailwind hex classes');
  assert.ok(!/console\.(?:log|debug|info|warn|error)\([^)]*(?:password|token|credentials)/i.test(loginModalSrc), 'Must not log passwords or tokens');
});

test('Demo accounts and role switchers are strictly gated with import.meta.env.DEV and zero process.env usage in browser code', () => {
  assert.ok(loginModalSrc.includes('import.meta.env.DEV'), 'LoginModal demo UI must check import.meta.env.DEV');
  assert.ok(!loginModalSrc.includes('process.env'), 'Browser Vite code must not reference Node process.env');
  assert.ok(authContextSrc.includes('if (!import.meta.env.DEV)'), 'AuthContext.loginDemo must block non-dev calls');
  const switchMatches = (navbarSrc.match(/Switch to Buyer Mode/g) || []).length;
  assert.strictEqual(switchMatches, 2, 'Navbar must have desktop and mobile Switch to Buyer Mode items');
  const devGuardMatches = (navbarSrc.match(/import\.meta\.env\.DEV/g) || []).length;
  assert.ok(devGuardMatches >= 7, 'Navbar must wrap all demo switchers including Switch to Buyer Mode in import.meta.env.DEV');
});

test('validateAuthField and getPasswordStrength enforce email, non-blank password, confirmPassword, and phone rules', () => {
  const jiti = createJiti(path.resolve(frontendSrcDir, 'App.jsx'), {
    jsx: true,
    extensions: ['.js', '.jsx', '.mjs', '.cjs', '.json'],
    fsCache: false,
  });
  const { validateAuthField, getPasswordStrength } = jiti(loginModalPath);

  assert.strictEqual(validateAuthField('email', { email: 'user@shopkart.com' }, 'login'), '');
  assert.ok(validateAuthField('email', { email: 'invalid-email' }, 'login').includes('valid email'));
  assert.ok(validateAuthField('password', { password: '123' }, 'login').includes('at least 6'));
  assert.ok(validateAuthField('password', { password: '      ' }, 'login').includes('blank'));
  assert.strictEqual(validateAuthField('password', { password: 'buyer123' }, 'login'), '');
  assert.ok(
    validateAuthField('confirmPassword', { password: 'Strong@123', confirmPassword: 'Strong@1234' }, 'register').includes('do not match')
  );
  assert.strictEqual(
    validateAuthField('confirmPassword', { password: 'Strong@123', confirmPassword: 'Strong@123' }, 'register'),
    ''
  );
  assert.strictEqual(validateAuthField('phone', { phone: '' }, 'register'), '');
  assert.strictEqual(validateAuthField('phone', { phone: '9876543210' }, 'register'), '');
  assert.ok(validateAuthField('phone', { phone: '12345' }, 'register').includes('10-digit'));
  assert.strictEqual(getPasswordStrength('123')?.label, 'Weak');
  assert.strictEqual(getPasswordStrength('Secret123')?.label, 'Fair');
  assert.strictEqual(getPasswordStrength('Strong@1234')?.label, 'Strong');
});

test('LoginModal clears credential state on close/open and re-validates confirmPassword when password changes', () => {
  assert.ok(
    loginModalSrc.includes("setEmail('');") && loginModalSrc.includes("setPassword('');"),
    'LoginModal must clear email and password state when modal opens/closes'
  );
  assert.ok(
    loginModalSrc.includes('nextValues.confirmPassword.length > 0'),
    'LoginModal must re-validate confirmPassword on password change whenever confirmPassword is non-empty'
  );
});
