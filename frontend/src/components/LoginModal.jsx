import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  User,
  Lock,
  Loader2,
  Mail,
  Phone,
  Store,
  Eye,
  EyeOff,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { handleImageError } from '../utils/imageFallback';
import { restoreFocusIfConnected, trapFocusInContainer } from '../utils/focusTrap';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_REGEX = /^[6-9]\d{9}$/;

export function validateAuthField(field, values, activeMode = 'login') {
  const val = values[field] ?? '';
  switch (field) {
    case 'name':
      if (activeMode !== 'login' && (!val.trim() || val.trim().length < 2)) {
        return 'Full Name must be at least 2 characters';
      }
      return '';
    case 'storeName':
      if (activeMode === 'seller_reg' && (!val.trim() || val.trim().length < 2)) {
        return 'Store / Business Name is required';
      }
      return '';
    case 'email':
      if (!val.trim() || !EMAIL_REGEX.test(val.trim())) {
        return 'Please enter a valid email address';
      }
      return '';
    case 'phone':
      if (activeMode !== 'login' && val.trim() && !PHONE_REGEX.test(val.trim())) {
        return 'Enter a valid 10-digit Indian mobile number';
      }
      return '';
    case 'password':
      if (!val || val.length < 6) {
        return 'Password must be at least 6 characters';
      }
      if (!val.trim()) {
        return 'Password cannot be blank';
      }
      return '';
    case 'confirmPassword':
      if (activeMode !== 'login') {
        if (!val) return 'Please confirm your password';
        if (val !== values.password) return 'Passwords do not match';
      }
      return '';
    default:
      return '';
  }
}

export function getPasswordStrength(pwd) {
  if (!pwd) return null;
  let score = 0;
  if (pwd.length >= 6) score += 1;
  if (pwd.length >= 10) score += 1;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1;
  if (/\d/.test(pwd) && /[^A-Za-z0-9]/.test(pwd)) score += 1;

  if (pwd.length < 6 || score <= 1) {
    return { label: 'Weak', textClass: 'text-rose-700', barClass: 'bg-rose-500', widthClass: 'w-1/3' };
  }
  if (score <= 2) {
    return { label: 'Fair', textClass: 'text-sk-warning', barClass: 'bg-amber-500', widthClass: 'w-2/3' };
  }
  return { label: 'Strong', textClass: 'text-sk-green', barClass: 'bg-sk-green', widthClass: 'w-full' };
}

export function LoginModal({ isOpen, onClose, initialMode = 'login' }) {
  const { login, register, loginDemo } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState(initialMode); // 'login', 'register', 'seller_reg'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [storeName, setStoreName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [touched, setTouched] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [emailExistsConflict, setEmailExistsConflict] = useState(false);
  const [invalidCredentialsPrompt, setInvalidCredentialsPrompt] = useState(false);
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);
  const prevFocusRef = useRef(null);
  const closeBtnRef = useRef(null);
  const passwordInputRef = useRef(null);
  const confirmPasswordInputRef = useRef(null);
  const modalRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      if (!prevFocusRef.current) {
        prevFocusRef.current = document.activeElement;
      }
      setMode(initialMode);
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setName('');
      setPhone('');
      setStoreName('');
      setFieldErrors({});
      setTouched({});
      setError('');
      setEmailExistsConflict(false);
      setInvalidCredentialsPrompt(false);
      setShowPassword(false);
      setShowConfirmPassword(false);
      setShowForgotHelp(false);
      const timer = setTimeout(() => {
        closeBtnRef.current?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setName('');
    setPhone('');
    setStoreName('');
    setFieldErrors({});
    setTouched({});
    setError('');
    setEmailExistsConflict(false);
    setInvalidCredentialsPrompt(false);
    setShowPassword(false);
    setShowConfirmPassword(false);
    setShowForgotHelp(false);
    restoreFocusIfConnected(prevFocusRef);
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

  const validateSingleField = (field, values, activeMode = mode) =>
    validateAuthField(field, values, activeMode);

  const getCurrentValues = (overrides = {}) => ({
    name,
    storeName,
    email,
    phone,
    password,
    confirmPassword,
    ...overrides,
  });

  const handleFieldChange = (field, value, setter) => {
    setter(value);
    if (error) {
      setError('');
    }
    if (emailExistsConflict) {
      setEmailExistsConflict(false);
    }
    if (invalidCredentialsPrompt) {
      setInvalidCredentialsPrompt(false);
    }
    const nextValues = getCurrentValues({ [field]: value });
    if (touched[field] || fieldErrors[field]) {
      const msg = validateSingleField(field, nextValues);
      setFieldErrors((prev) => ({ ...prev, [field]: msg }));
    }
    if (
      field === 'password' &&
      mode !== 'login' &&
      (touched.confirmPassword || fieldErrors.confirmPassword || nextValues.confirmPassword.length > 0)
    ) {
      const confirmMsg = validateSingleField('confirmPassword', nextValues);
      setFieldErrors((prev) => ({ ...prev, confirmPassword: confirmMsg }));
    }
  };

  const handleFieldBlur = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const values = getCurrentValues();
    if (values[field]?.length > 0 || fieldErrors[field]) {
      const msg = validateSingleField(field, values);
      setFieldErrors((prev) => ({ ...prev, [field]: msg }));
    }
  };

  const isFieldValid = (field) => {
    const values = getCurrentValues();
    if (field === 'phone') {
      return Boolean(values.phone.trim()) && !validateSingleField('phone', values);
    }
    if (field === 'confirmPassword') {
      return Boolean(values.confirmPassword) && !validateSingleField('confirmPassword', values);
    }
    return Boolean(values[field]?.trim ? values[field].trim() : values[field]) && !validateSingleField(field, values);
  };

  const validateForm = () => {
    const values = getCurrentValues();
    const activeFields =
      mode === 'login'
        ? ['email', 'password']
        : mode === 'seller_reg'
        ? ['name', 'storeName', 'email', 'phone', 'password', 'confirmPassword']
        : ['name', 'email', 'phone', 'password', 'confirmPassword'];

    const errs = {};
    const nextTouched = { ...touched };
    for (const field of activeFields) {
      nextTouched[field] = true;
      const msg = validateSingleField(field, values);
      if (msg) errs[field] = msg;
    }
    setTouched(nextTouched);
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setFieldErrors({});
    setTouched({});
    setError('');
    setEmailExistsConflict(false);
    setInvalidCredentialsPrompt(false);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setShowForgotHelp(false);
  };

  const togglePasswordVisibility = (e) => {
    const wasPasswordFocused = document.activeElement === passwordInputRef.current;
    setShowPassword((prev) => !prev);
    if (wasPasswordFocused || e.detail > 0) {
      requestAnimationFrame(() => {
        passwordInputRef.current?.focus();
      });
    }
  };

  const toggleConfirmPasswordVisibility = (e) => {
    const wasConfirmFocused = document.activeElement === confirmPasswordInputRef.current;
    setShowConfirmPassword((prev) => !prev);
    if (wasConfirmFocused || e.detail > 0) {
      requestAnimationFrame(() => {
        confirmPasswordInputRef.current?.focus();
      });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    setError('');
    setEmailExistsConflict(false);
    setInvalidCredentialsPrompt(false);
    if (!validateForm()) return;

    submittingRef.current = true;
    setLoading(true);

    try {
      if (mode === 'login') {
        await login(email.trim(), password);
        toast.success('Welcome back! You are now signed in.');
      } else {
        await register({
          name: name.trim(),
          email: email.trim(),
          password,
          phone: phone.trim(),
          role: mode === 'seller_reg' ? 'SELLER' : 'BUYER',
          storeName: mode === 'seller_reg' ? storeName.trim() : undefined,
        });
        toast.success(
          mode === 'seller_reg'
            ? 'Seller account created! Welcome to ShopKart.'
            : 'Account created! You are now signed in.'
        );
      }
      onClose();
    } catch (err) {
      const isDuplicateEmail =
        mode !== 'login' &&
        (err?.code === 'EMAIL_EXISTS' ||
          err?.status === 409 ||
          /already\s+(?:registered|exists)/i.test(err?.message || ''));
      if (isDuplicateEmail) {
        setEmailExistsConflict(true);
        setInvalidCredentialsPrompt(false);
        setError('An account with this email already exists.');
      } else {
        setEmailExistsConflict(false);
        setInvalidCredentialsPrompt(
          mode === 'login' && (err?.status === 401 || err?.code === 'INVALID_CREDENTIALS')
        );
        setError(err?.message || 'Authentication failed');
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleQuickDemo = async (role) => {
    if (!import.meta.env.DEV || submittingRef.current || loading) return;
    setError('');
    setEmailExistsConflict(false);
    setInvalidCredentialsPrompt(false);
    submittingRef.current = true;
    setLoading(true);
    try {
      await loginDemo(role);
      toast.success(`Signed in as ${role.toLowerCase()} demo account.`);
      onClose();
    } catch (err) {
      setError(err?.message || 'Demo login failed');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const passwordStrength = mode !== 'login' ? getPasswordStrength(password) : null;

  const getInputBorderClass = (field) => {
    if (fieldErrors[field]) {
      return 'border-rose-500 focus:border-rose-600 focus:ring-2 focus:ring-rose-500/30';
    }
    if (isFieldValid(field)) {
      return 'border-sk-green focus:border-sk-green focus:ring-2 focus:ring-sk-green/30';
    }
    return 'border-gray-300 focus:border-sk-navy focus:ring-2 focus:ring-sk-navy/30';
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
          className="absolute top-3 right-3 bg-white/90 md:bg-transparent text-sk-navy md:text-sk-muted hover:text-gray-900 z-10 p-1.5 rounded-full shadow-xs md:shadow-none cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Left Side: ShopKart Deep Navy Branding Banner */}
        <div className="bg-gradient-to-b from-sk-navy to-sk-navy-dark text-white p-5 sm:p-8 md:w-5/12 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap pr-8 md:pr-0">
              <h2 id="login-modal-title" className="text-2xl font-bold tracking-tight">
                {mode === 'login'
                  ? 'Login'
                  : mode === 'seller_reg'
                  ? 'Join as Seller'
                  : 'Looks like you’re new here!'}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-sk-green-light text-sk-green border border-emerald-200 shadow-xs">
                <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                SECURE
              </span>
            </div>
            <p className="text-blue-100 text-sm mt-3 leading-relaxed">
              {mode === 'login'
                ? 'Get access to your Orders, Wishlist, Recommendations & Fast Delivery.'
                : mode === 'seller_reg'
                ? 'Reach millions of buyers across India on ShopKart’s marketplace.'
                : 'Sign up with your details to start shopping on ShopKart.'}
            </p>
          </div>

          <div className="mt-6 md:mt-8 flex items-center gap-2">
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
        <div className="p-5 pt-11 sm:p-7 sm:pt-12 md:w-7/12 flex flex-col justify-between">
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            {error && (
              <div
                role="alert"
                className="bg-red-50 text-red-700 text-xs p-3 rounded border border-red-200 font-medium flex flex-col gap-1.5"
              >
                <span>{error}</span>
                {emailExistsConflict && mode !== 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="self-start text-xs font-bold text-sk-navy hover:text-sk-navy-dark underline cursor-pointer rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy"
                  >
                    Log in with {email.trim()} instead
                  </button>
                )}
                {invalidCredentialsPrompt && mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="self-start text-xs font-bold text-sk-navy hover:text-sk-navy-dark underline cursor-pointer rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy"
                  >
                    New to ShopKart? Create an account instead
                  </button>
                )}
              </div>
            )}

            {mode !== 'login' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-gray-700 mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-sk-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => handleFieldChange('name', e.target.value, setName)}
                    onBlur={() => handleFieldBlur('name')}
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'auth-name-err' : undefined}
                    placeholder="Enter your name"
                    className={`w-full pl-9 pr-9 py-2 text-sm border rounded focus:outline-none transition-colors ${getInputBorderClass('name')}`}
                  />
                  {isFieldValid('name') && (
                    <CheckCircle2 className="w-4 h-4 text-sk-green absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  )}
                </div>
                {fieldErrors.name && (
                  <p id="auth-name-err" role="alert" className="text-[11px] text-rose-700 font-semibold mt-1">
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
                  <Store className="w-4 h-4 text-sk-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="auth-store-name"
                    name="organization"
                    type="text"
                    autoComplete="organization"
                    required
                    value={storeName}
                    onChange={(e) => handleFieldChange('storeName', e.target.value, setStoreName)}
                    onBlur={() => handleFieldBlur('storeName')}
                    aria-invalid={Boolean(fieldErrors.storeName)}
                    aria-describedby={fieldErrors.storeName ? 'auth-store-err' : undefined}
                    placeholder="e.g. Apex Electronics Hub"
                    className={`w-full pl-9 pr-9 py-2 text-sm border rounded focus:outline-none transition-colors ${getInputBorderClass('storeName')}`}
                  />
                  {isFieldValid('storeName') && (
                    <CheckCircle2 className="w-4 h-4 text-sk-green absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  )}
                </div>
                {fieldErrors.storeName && (
                  <p id="auth-store-err" role="alert" className="text-[11px] text-rose-700 font-semibold mt-1">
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
                <Mail className="w-4 h-4 text-sk-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => handleFieldChange('email', e.target.value, setEmail)}
                  onBlur={() => handleFieldBlur('email')}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'auth-email-err' : undefined}
                  placeholder="Enter email address"
                  className={`w-full pl-9 pr-9 py-2 text-sm border rounded focus:outline-none transition-colors ${getInputBorderClass('email')}`}
                />
                {isFieldValid('email') && (
                  <CheckCircle2 className="w-4 h-4 text-sk-green absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                )}
              </div>
              {fieldErrors.email && (
                <p id="auth-email-err" role="alert" className="text-[11px] text-rose-700 font-semibold mt-1">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            {mode !== 'login' && (
              <div>
                <label htmlFor="auth-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                  Phone Number <span className="text-sk-muted font-normal">(Optional)</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-sk-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="auth-phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => handleFieldChange('phone', e.target.value, setPhone)}
                    onBlur={() => handleFieldBlur('phone')}
                    aria-invalid={Boolean(fieldErrors.phone)}
                    aria-describedby={fieldErrors.phone ? 'auth-phone-err' : undefined}
                    placeholder="10-digit mobile number"
                    className={`w-full pl-9 pr-9 py-2 text-sm border rounded focus:outline-none transition-colors ${getInputBorderClass('phone')}`}
                  />
                  {isFieldValid('phone') && (
                    <CheckCircle2 className="w-4 h-4 text-sk-green absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  )}
                </div>
                {fieldErrors.phone && (
                  <p id="auth-phone-err" role="alert" className="text-[11px] text-rose-700 font-semibold mt-1">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="auth-password" className="block text-xs font-semibold text-gray-700">
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => setShowForgotHelp((prev) => !prev)}
                    className="text-xs font-semibold text-sk-navy hover:text-sk-navy-dark hover:underline cursor-pointer rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
                  >
                    Forgot Password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-sk-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  ref={passwordInputRef}
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  value={password}
                  onChange={(e) => handleFieldChange('password', e.target.value, setPassword)}
                  onBlur={() => handleFieldBlur('password')}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    [
                      fieldErrors.password ? 'auth-password-err' : null,
                      passwordStrength ? 'auth-password-strength' : null,
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  placeholder="At least 6 characters"
                  className={`w-full pl-9 pr-16 py-2 text-sm border rounded focus:outline-none transition-colors ${getInputBorderClass('password')}`}
                />
                {isFieldValid('password') && (
                  <CheckCircle2 className="w-4 h-4 text-sk-green absolute right-9 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                )}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={togglePasswordVisibility}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-sk-muted hover:text-sk-navy hover:bg-gray-100 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
                >
                  {showPassword ? (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p id="auth-password-err" role="alert" className="text-[11px] text-rose-700 font-semibold mt-1">
                  {fieldErrors.password}
                </p>
              )}
              {passwordStrength && (
                <div id="auth-password-strength" className="mt-1.5 space-y-1" aria-live="polite">
                  <div className="h-1 w-full bg-gray-200 rounded-full overflow-hidden">
                    <div className={`h-full transition-all duration-200 ${passwordStrength.barClass} ${passwordStrength.widthClass}`} />
                  </div>
                  <p className={`text-[11px] font-semibold ${passwordStrength.textClass}`}>
                    Password strength: {passwordStrength.label}
                  </p>
                </div>
              )}
            </div>

            {mode === 'login' && showForgotHelp && (
              <div
                role="status"
                aria-live="polite"
                className="bg-blue-50 border border-blue-200 rounded p-2.5 text-[11px] text-sk-navy space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">Password Recovery Support</span>
                  <button
                    type="button"
                    onClick={() => setShowForgotHelp(false)}
                    className="text-sk-navy hover:underline font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy rounded-xs"
                  >
                    Dismiss
                  </button>
                </div>
                <p className="text-gray-700 leading-relaxed">
                  Please contact <span className="font-semibold">support@shopkart.com</span>
                  {email.trim() && EMAIL_REGEX.test(email.trim()) ? ` from ${email.trim()}` : ''} to reset your password
                  {import.meta.env.DEV ? ', or use the 1-Click Demo Accounts below for local testing.' : '.'}
                </p>
              </div>
            )}

            {mode !== 'login' && (
              <div>
                <label htmlFor="auth-confirm-password" className="block text-xs font-semibold text-gray-700 mb-1">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-sk-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    ref={confirmPasswordInputRef}
                    id="auth-confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => handleFieldChange('confirmPassword', e.target.value, setConfirmPassword)}
                    onBlur={() => handleFieldBlur('confirmPassword')}
                    aria-invalid={Boolean(fieldErrors.confirmPassword)}
                    aria-describedby={fieldErrors.confirmPassword ? 'auth-confirm-password-err' : undefined}
                    placeholder="Re-enter your password"
                    className={`w-full pl-9 pr-16 py-2 text-sm border rounded focus:outline-none transition-colors ${getInputBorderClass('confirmPassword')}`}
                  />
                  {isFieldValid('confirmPassword') && (
                    <CheckCircle2 className="w-4 h-4 text-sk-green absolute right-9 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={toggleConfirmPasswordVisibility}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    aria-pressed={showConfirmPassword}
                    title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-sk-muted hover:text-sk-navy hover:bg-gray-100 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
                  >
                    {showConfirmPassword ? (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {fieldErrors.confirmPassword && (
                  <p id="auth-confirm-password-err" role="alert" className="text-[11px] text-rose-700 font-semibold mt-1">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>
            )}

            <p className="text-[11px] text-sk-muted leading-tight">
              By continuing, you agree to ShopKart’s Terms of Use and Privacy Policy.
            </p>

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="w-full bg-sk-orange hover:bg-sk-orange-hover text-white font-bold py-2.5 rounded shadow-sm transition text-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-2"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {loading
                  ? 'Processing...'
                  : mode === 'login'
                  ? 'Login'
                  : mode === 'seller_reg'
                  ? 'Register as Seller'
                  : 'Continue'}
              </span>
            </button>
          </form>

          {/* Quick Demo Logins for instant evaluation (DEV ONLY) */}
          {import.meta.env.DEV && (
            <div className="mt-4 pt-3.5 border-t border-gray-100">
              <span className="text-[11px] font-semibold text-sk-muted block mb-2 uppercase">
                1-Click Demo Accounts (Instant Access - Dev Only):
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickDemo('BUYER')}
                  className="text-xs py-1.5 px-2 bg-blue-50 text-sk-navy hover:bg-blue-100 font-semibold rounded border border-blue-200 transition text-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
                >
                  Buyer
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickDemo('SELLER')}
                  className="text-xs py-1.5 px-2 bg-amber-50 text-amber-800 hover:bg-amber-100 font-semibold rounded border border-amber-200 transition text-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
                >
                  Seller
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickDemo('ADMIN')}
                  className="text-xs py-1.5 px-2 bg-purple-50 text-purple-800 hover:bg-purple-100 font-semibold rounded border border-purple-200 transition text-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
                >
                  Admin
                </button>
              </div>
            </div>
          )}

          {/* Transport Security Note & Mode Switcher */}
          <div className="mt-4 pt-3 border-t border-gray-100 space-y-2.5 text-center">
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-sk-muted font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-sk-green shrink-0" aria-hidden="true" />
              <span>Secured with HTTPS / TLS encrypted transport</span>
            </div>

            <div className="text-xs text-gray-600">
              {mode === 'login' ? (
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-sk-navy font-semibold hover:underline cursor-pointer rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
                >
                  New to ShopKart? Create an account
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-sk-navy font-semibold hover:underline cursor-pointer rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1"
                >
                  Existing User? Log in
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
