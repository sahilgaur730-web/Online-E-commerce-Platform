import React, { useState, useEffect, useRef } from 'react';
import { X, User, Lock, Mail, Phone, Store } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { handleImageError } from '../utils/imageFallback';
import { restoreFocusIfConnected, trapFocusInContainer } from '../utils/focusTrap';

export function LoginModal({ isOpen, onClose, initialMode = 'login' }) {
  const { login, register, loginDemo } = useAuth();
  const [mode, setMode] = useState(initialMode); // 'login', 'register', 'seller_reg'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [storeName, setStoreName] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const prevFocusRef = useRef(null);
  const closeBtnRef = useRef(null);
  const modalRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      prevFocusRef.current = document.activeElement;
      setMode(initialMode);
      setFieldErrors({});
      setError('');
      const timer = setTimeout(() => {
        closeBtnRef.current?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
    if (!isOpen) {
      restoreFocusIfConnected(prevFocusRef);
    }
  }, [isOpen, initialMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'Tab') {
        trapFocusInContainer(e, modalRef.current);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const validateForm = () => {
    const errs = {};
    if (mode !== 'login' && (!name.trim() || name.trim().length < 2)) {
      errs.name = 'Full Name must be at least 2 characters';
    }
    if (mode === 'seller_reg' && (!storeName.trim() || storeName.trim().length < 2)) {
      errs.storeName = 'Store / Business Name is required';
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Please enter a valid email address';
    }
    if (mode !== 'login' && phone.trim() && !/^[6-9]\d{9}$/.test(phone.trim())) {
      errs.phone = 'Enter a valid 10-digit Indian mobile number';
    }
    if (!password || password.length < 6) {
      errs.password = 'Password must be at least 6 characters';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!validateForm()) return;
    setLoading(true);

    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register({
          name,
          email,
          password,
          phone,
          role: mode === 'seller_reg' ? 'SELLER' : 'BUYER',
          storeName: mode === 'seller_reg' ? storeName : undefined,
        });
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDemo = async (role) => {
    setError('');
    setLoading(true);
    try {
      await loginDemo(role);
      onClose();
    } catch (err) {
      setError(err.message || 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-xs shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col md:flex-row relative max-h-[90vh] overflow-y-auto">
        {/* Close Button */}
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label="Close authentication modal"
          className="absolute top-3 right-3 text-sk-muted hover:text-gray-800 z-10 p-1.5 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Left Side: ShopKart Deep Navy Branding Banner */}
        <div className="bg-gradient-to-b from-sk-navy to-sk-navy-dark text-white p-6 sm:p-8 md:w-5/12 flex flex-col justify-between">
          <div>
            <h2 id="login-modal-title" className="text-2xl font-bold tracking-tight">
              {mode === 'login'
                ? 'Login'
                : mode === 'seller_reg'
                ? 'Join as Seller'
                : 'Looks like you’re new here!'}
            </h2>
            <p className="text-blue-100 text-sm mt-3 leading-relaxed">
              {mode === 'login'
                ? 'Get access to your Orders, Wishlist, Recommendations & Fast Delivery.'
                : mode === 'seller_reg'
                ? 'Reach millions of buyers across India on ShopKart’s marketplace.'
                : 'Sign up with your details to start shopping on ShopKart.'}
            </p>
          </div>

          <div className="mt-8 flex items-center gap-2">
            <img
              src="/logo.png"
              alt="ShopKart"
              onError={(e) =>
                handleImageError(e, {
                  label: 'ShopKart',
                  variant: 'hero',
                })
              }
              className="w-11 h-11 object-contain bg-white rounded-md p-1 shadow-sm"
            />
            <div>
              <div className="font-bold text-sm">
                Shop<span className="text-sk-gold-soft">Kart</span>
              </div>
              <div className="text-[11px] text-amber-300 font-medium">Shop Smart • Live Better</div>
            </div>
          </div>
        </div>

        {/* Right Side: Form & Quick Logins */}
        <div className="p-6 sm:p-8 md:w-7/12 flex flex-col justify-between">
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {error && (
              <div role="alert" className="bg-red-50 text-red-700 text-xs p-2.5 rounded border border-red-200">
                {error}
              </div>
            )}

            {mode !== 'login' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-gray-700 mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-sk-muted absolute left-3 top-3" />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: '' }));
                    }}
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'auth-name-err' : undefined}
                    placeholder="Enter your name"
                    className={`w-full pl-9 pr-3 py-2 text-sm border rounded focus:outline-none ${
                      fieldErrors.name ? 'border-rose-500' : 'border-gray-300 focus:border-sk-navy'
                    }`}
                  />
                </div>
                {fieldErrors.name && (
                  <p id="auth-name-err" className="text-[11px] text-rose-700 font-semibold mt-1">
                    {fieldErrors.name}
                  </p>
                )}
              </div>
            )}

            {mode === 'seller_reg' && (
              <div>
                <label htmlFor="auth-store-name" className="block text-xs font-semibold text-gray-700 mb-1">
                  Store / Business Name
                </label>
                <div className="relative">
                  <Store className="w-4 h-4 text-sk-muted absolute left-3 top-3" />
                  <input
                    id="auth-store-name"
                    type="text"
                    required
                    value={storeName}
                    onChange={(e) => {
                      setStoreName(e.target.value);
                      if (fieldErrors.storeName) setFieldErrors((p) => ({ ...p, storeName: '' }));
                    }}
                    aria-invalid={Boolean(fieldErrors.storeName)}
                    aria-describedby={fieldErrors.storeName ? 'auth-store-err' : undefined}
                    placeholder="e.g. Apex Electronics Hub"
                    className={`w-full pl-9 pr-3 py-2 text-sm border rounded focus:outline-none ${
                      fieldErrors.storeName ? 'border-rose-500' : 'border-gray-300 focus:border-sk-navy'
                    }`}
                  />
                </div>
                {fieldErrors.storeName && (
                  <p id="auth-store-err" className="text-[11px] text-rose-700 font-semibold mt-1">
                    {fieldErrors.storeName}
                  </p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-gray-700 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-sk-muted absolute left-3 top-3" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: '' }));
                  }}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'auth-email-err' : undefined}
                  placeholder="Enter email address"
                  className={`w-full pl-9 pr-3 py-2 text-sm border rounded focus:outline-none ${
                    fieldErrors.email ? 'border-rose-500' : 'border-gray-300 focus:border-sk-navy'
                  }`}
                />
              </div>
              {fieldErrors.email && (
                <p id="auth-email-err" className="text-[11px] text-rose-700 font-semibold mt-1">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            {mode !== 'login' && (
              <div>
                <label htmlFor="auth-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-sk-muted absolute left-3 top-3" />
                  <input
                    id="auth-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }));
                    }}
                    aria-invalid={Boolean(fieldErrors.phone)}
                    aria-describedby={fieldErrors.phone ? 'auth-phone-err' : undefined}
                    placeholder="10-digit mobile number"
                    className={`w-full pl-9 pr-3 py-2 text-sm border rounded focus:outline-none ${
                      fieldErrors.phone ? 'border-rose-500' : 'border-gray-300 focus:border-sk-navy'
                    }`}
                  />
                </div>
                {fieldErrors.phone && (
                  <p id="auth-phone-err" className="text-[11px] text-rose-700 font-semibold mt-1">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-gray-700 mb-1">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-sk-muted absolute left-3 top-3" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: '' }));
                  }}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'auth-password-err' : undefined}
                  placeholder="At least 6 characters"
                  className={`w-full pl-9 pr-3 py-2 text-sm border rounded focus:outline-none ${
                    fieldErrors.password ? 'border-rose-500' : 'border-gray-300 focus:border-sk-navy'
                  }`}
                />
              </div>
              {fieldErrors.password && (
                <p id="auth-password-err" className="text-[11px] text-rose-700 font-semibold mt-1">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <p className="text-[11px] text-sk-muted leading-tight">
              By continuing, you agree to ShopKart’s Terms of Use and Privacy Policy.
            </p>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-sk-orange hover:bg-sk-orange-hover text-white font-bold py-2.5 rounded shadow-sm transition text-sm cursor-pointer disabled:opacity-60"
            >
              {loading
                ? 'Processing...'
                : mode === 'login'
                ? 'Login'
                : mode === 'seller_reg'
                ? 'Register as Seller'
                : 'Continue'}
            </button>
          </form>

          {/* Quick Demo Logins for instant evaluation (DEV ONLY) */}
          {import.meta.env.DEV && (
            <div className="mt-5 pt-4 border-t border-gray-100">
              <span className="text-[11px] font-semibold text-sk-muted block mb-2 uppercase">
                1-Click Demo Accounts (Instant Access - Dev Only):
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleQuickDemo('BUYER')}
                  className="text-xs py-1.5 px-2 bg-blue-50 text-sk-navy hover:bg-blue-100 font-semibold rounded border border-blue-200 transition text-center cursor-pointer"
                >
                  Buyer
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDemo('SELLER')}
                  className="text-xs py-1.5 px-2 bg-amber-50 text-amber-800 hover:bg-amber-100 font-semibold rounded border border-amber-200 transition text-center cursor-pointer"
                >
                  Seller
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDemo('ADMIN')}
                  className="text-xs py-1.5 px-2 bg-purple-50 text-purple-800 hover:bg-purple-100 font-semibold rounded border border-purple-200 transition text-center cursor-pointer"
                >
                  Admin
                </button>
              </div>
            </div>
          )}

          {/* Mode Switcher */}
          <div className="mt-4 text-center text-xs text-gray-600">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setFieldErrors({});
                }}
                className="text-sk-navy font-semibold hover:underline cursor-pointer"
              >
                New to ShopKart? Create an account
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setFieldErrors({});
                }}
                className="text-sk-navy font-semibold hover:underline cursor-pointer"
              >
                Existing User? Log in
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
