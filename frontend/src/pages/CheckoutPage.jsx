import React, { useState, useEffect, useRef } from 'react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { api, generateUuid } from '../api/client';
import {
  CheckCircle,
  Plus,
  ShieldCheck,
  Package,
  CreditCard,
  QrCode,
  Building2,
  Banknote,
  Check,
  ArrowRight,
  Award,
  RefreshCw,
  X,
  AlertCircle,
  Lock,
  ArrowLeft,
  MapPin,
  Pencil,
  Trash2,
  Home,
  Briefcase,
  Tag,
  Truck,
  Loader2,
} from 'lucide-react';
import { ScratchCard } from '../components/ScratchCard';
import { ConfirmModal } from '../components/ConfirmModal';
import { LocationPickerMap } from '../components/LocationPickerMap';
import {
  EMPTY_ADDRESS_FORM,
  extractPostalApiDetails,
  formatIndianMobile,
  hasGeoCoordinates,
  isValidIndianMobile,
  isValidIndianPincode,
  normalizeAddressType,
} from '../utils/addressValidation';
import { restoreFocusIfConnected, trapFocusInContainer } from '../utils/focusTrap';

export function CheckoutPage({ onOrderPlaced, onViewOrders, onBackToCart }) {
  const { cart, clearCart } = useCart();
  const { isAuthenticated } = useAuth();

  // 3-Step Checkout Stepper: 1: Delivery Address, 2: Payment Option, 3: Confirmation
  const [activeStep, setActiveStep] = useState(1);
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);

  // Address Form Validation & Input Feedback States
  const [addressErrors, setAddressErrors] = useState({});
  const [addressTouched, setAddressTouched] = useState({});
  const [editingAddressId, setEditingAddressId] = useState(null);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [deleteConfirmAddress, setDeleteConfirmAddress] = useState(null);

  // New / Edit Address Form State (no hardcoded defaults)
  const [newAddress, setNewAddress] = useState({ ...EMPTY_ADDRESS_FORM });

  // Indian PIN code lookup & serviceability state
  const [pinLookupState, setPinLookupState] = useState({
    status: 'idle', // 'idle' | 'loading' | 'success' | 'invalid' | 'unavailable'
    city: '',
    state: '',
    localities: [],
    message: '',
    pin: '',
  });
  const latestPincodeRef = useRef('');
  const citySourceRef = useRef('empty'); // 'empty' | 'pin' | 'map' | 'manual'
  const stateSourceRef = useRef('empty'); // 'empty' | 'pin' | 'map' | 'manual'

  // Payment Options
  const [paymentMethod, setPaymentMethod] = useState('UPI'); // 'UPI', 'CARD', 'NET_BANKING', 'COD'

  // UPI State
  const [selectedUpiApp, setSelectedUpiApp] = useState('GPay');
  const [upiId, setUpiId] = useState('rahul.sharma@okaxis');
  const [upiVerified, setUpiVerified] = useState(false);
  const [upiError, setUpiError] = useState('');

  // Card State
  const [cardNumber, setCardNumber] = useState('4532 8921 7734 9012');
  const [cardHolder, setCardHolder] = useState('RAHUL SHARMA');
  const [cardExpiry, setCardExpiry] = useState('08/28');
  const [cardCvv, setCardCvv] = useState('834');
  const [cardErrors, setCardErrors] = useState({});
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otpValue, setOtpValue] = useState('7392');
  const [otpError, setOtpError] = useState('');

  // Net Banking State
  const [selectedBank, setSelectedBank] = useState('HDFC');

  // COD Captcha State
  const [captchaCode, setCaptchaCode] = useState('8492');
  const [enteredCaptcha, setEnteredCaptcha] = useState('');
  const [captchaError, setCaptchaError] = useState('');

  // SuperCoins Loyalty Redemption
  const [superCoinsBalance, setSuperCoinsBalance] = useState(() => {
    try {
      return parseInt(localStorage.getItem('shopkart_supercoins') || '120', 10);
    } catch {
      return 120;
    }
  });
  const [useSuperCoins, setUseSuperCoins] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState(null);

  // Dedicated Payment Failure View State (Requirement R3)
  const [paymentFailure, setPaymentFailure] = useState(null);
  const [addressActionError, setAddressActionError] = useState('');
  const [addressFormError, setAddressFormError] = useState('');
  const orderIdempotencyKeyRef = useRef(null);
  const paymentIdempotencyKeyRef = useRef(null);
  const otpInputRef = useRef(null);
  const otpModalRef = useRef(null);
  const prevFocusRef = useRef(null);
  const failureModalRef = useRef(null);
  const failureRetryBtnRef = useRef(null);
  const failurePrevFocusRef = useRef(null);
  const isSubmittingRef = useRef(isSubmitting);
  const paymentFailureRef = useRef(paymentFailure);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  useEffect(() => {
    paymentFailureRef.current = paymentFailure;
  }, [paymentFailure]);

  const hasPaymentFailure = Boolean(paymentFailure);
  useEffect(() => {
    if (hasPaymentFailure) {
      failurePrevFocusRef.current =
        document.activeElement && document.activeElement !== document.body
          ? document.activeElement
          : prevFocusRef.current;
      const timer = setTimeout(() => failureRetryBtnRef.current?.focus(), 0);
      const handleKeyDown = (e) => {
        if (e.key === 'Escape' && !isSubmittingRef.current) {
          setPaymentFailure(null);
        } else if (e.key === 'Tab') {
          trapFocusInContainer(e, failureModalRef.current);
        }
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        clearTimeout(timer);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }
    restoreFocusIfConnected(failurePrevFocusRef);
  }, [hasPaymentFailure]);

  useEffect(() => {
    if (showOtpModal) {
      prevFocusRef.current = document.activeElement;
      setOtpError('');
      const timer = setTimeout(() => otpInputRef.current?.focus(), 0);
      const handleKeyDown = (e) => {
        if (e.key === 'Escape' && !isSubmittingRef.current) {
          setShowOtpModal(false);
        } else if (e.key === 'Tab') {
          trapFocusInContainer(e, otpModalRef.current);
        }
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        clearTimeout(timer);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }
    if (!paymentFailureRef.current) {
      restoreFocusIfConnected(prevFocusRef);
    } else {
      prevFocusRef.current = null;
    }
  }, [showOtpModal]);

  useEffect(() => {
    const handleStorage = () => {
      const coins = parseInt(localStorage.getItem('shopkart_supercoins') || '120', 10);
      setSuperCoinsBalance(coins);
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('shopkart_coins_updated', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('shopkart_coins_updated', handleStorage);
    };
  }, []);

  const loadAddresses = React.useCallback(async () => {
    try {
      const data = await api.getAddresses();
      const list = Array.isArray(data) ? data : [];
      setAddresses(list);
      if (list.length > 0) {
        const def = list.find((a) => a.default) || list[0];
        setSelectedAddressId(def.id);
        setShowNewAddressForm(false);
      } else {
        setSelectedAddressId(null);
        setShowNewAddressForm(true);
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      loadAddresses();
    }
  }, [isAuthenticated, loadAddresses]);

  useEffect(() => {
    const pin = (newAddress.pincode || '').trim();
    latestPincodeRef.current = pin;

    if (!showNewAddressForm) {
      return;
    }

    if (!pin) {
      setPinLookupState({ status: 'idle', city: '', state: '', localities: [], message: '', pin: '' });
      return;
    }

    if (!isValidIndianPincode(pin)) {
      setPinLookupState({ status: 'idle', city: '', state: '', localities: [], message: '', pin });
      return;
    }

    const controller = new AbortController();
    let timeoutId = null;
    setPinLookupState((prev) => ({
      ...prev,
      status: 'loading',
      message: 'Checking delivery serviceability...',
      pin,
    }));

    const debounceTimer = setTimeout(async () => {
      timeoutId = setTimeout(() => controller.abort(), 5000);
      try {
        let rawPayload = null;
        try {
          const response = await fetch(`https://api.postalpincode.in/pincode/${pin}`, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          });
          if (!response.ok) {
            throw new Error(`Postal API returned ${response.status}`);
          }
          rawPayload = await response.json();
        } catch (directErr) {
          if (directErr?.name === 'AbortError') throw directErr;
          rawPayload = await api.lookupPincode(pin, { signal: controller.signal });
        }

        clearTimeout(timeoutId);
        if (controller.signal.aborted || latestPincodeRef.current !== pin) {
          return;
        }

        const parsed = extractPostalApiDetails(rawPayload);
        if (parsed.ok) {
          setPinLookupState({
            status: 'success',
            city: parsed.city,
            state: parsed.state,
            localities: parsed.localities,
            message: '',
            pin,
          });
          const canAutoFillCity = Boolean(
            parsed.city && (citySourceRef.current === 'empty' || citySourceRef.current === 'pin')
          );
          const canAutoFillState = Boolean(
            parsed.state && (stateSourceRef.current === 'empty' || stateSourceRef.current === 'pin')
          );
          if (canAutoFillCity) citySourceRef.current = 'pin';
          if (canAutoFillState) stateSourceRef.current = 'pin';

          setNewAddress((prev) => {
            if ((prev.pincode || '').trim() !== pin) return prev;
            const next = { ...prev };
            if (canAutoFillCity && (!prev.city.trim() || citySourceRef.current === 'pin')) {
              next.city = parsed.city;
            }
            if (canAutoFillState && (!prev.state.trim() || stateSourceRef.current === 'pin')) {
              next.state = parsed.state;
            }
            return next;
          });
          if (canAutoFillCity || canAutoFillState) {
            setAddressErrors((errPrev) => ({
              ...errPrev,
              ...(canAutoFillCity ? { city: '' } : {}),
              ...(canAutoFillState ? { state: '' } : {}),
            }));
          }
        } else {
          setPinLookupState({
            status: 'invalid',
            city: '',
            state: '',
            localities: [],
            message: 'PIN code not found or unserviceable — please verify or enter City & State manually.',
            pin,
          });
        }
      } catch (err) {
        clearTimeout(timeoutId);
        if (err?.name === 'AbortError' || latestPincodeRef.current !== pin) {
          return;
        }
        setPinLookupState({
          status: 'unavailable',
          city: '',
          state: '',
          localities: [],
          message: 'Auto-fill unavailable — please enter City & State manually.',
          pin,
        });
      }
    }, 350);

    return () => {
      clearTimeout(debounceTimer);
      if (timeoutId) clearTimeout(timeoutId);
      controller.abort();
    };
  }, [newAddress.pincode, showNewAddressForm]);

  const generateCaptcha = () => {
    const code = Math.floor(1000 + Math.random() * 9000).toString();
    setCaptchaCode(code);
    setEnteredCaptcha('');
    setCaptchaError('');
  };

  // Indian Mobile & PIN code regex validations
  const validateAddressField = (field, value) => {
    let error = '';
    const trimmed = (value || '').trim();
    if (field === 'fullName') {
      if (!trimmed) {
        error = 'Full Name is required';
      } else if (trimmed.length < 2) {
        error = 'Full Name must be at least 2 characters';
      }
    } else if (field === 'phone') {
      if (!trimmed) {
        error = '10-digit mobile number is required';
      } else if (!isValidIndianMobile(trimmed)) {
        error = 'Enter a valid 10-digit Indian mobile number (e.g. 9876543210)';
      }
    } else if (field === 'pincode') {
      if (!trimmed) {
        error = 'PIN code is required';
      } else if (!isValidIndianPincode(trimmed)) {
        error = 'Enter a valid 6-digit Indian PIN code (e.g. 560103)';
      }
    } else if (field === 'city') {
      if (!trimmed) {
        error = 'City is required';
      } else if (trimmed.length < 2) {
        error = 'Enter a valid city name';
      }
    } else if (field === 'state') {
      if (!trimmed) {
        error = 'State is required';
      } else if (trimmed.length < 2) {
        error = 'Enter a valid state name';
      }
    } else if (field === 'streetAddress') {
      if (!trimmed) {
        error = 'Street address is required';
      } else if (trimmed.length < 5) {
        error = 'Street address must be at least 5 characters';
      }
    }
    return error;
  };

  const resetAddressForm = () => {
    setNewAddress({ ...EMPTY_ADDRESS_FORM });
    setEditingAddressId(null);
    setAddressErrors({});
    setAddressTouched({});
    setAddressFormError('');
    setPinLookupState({ status: 'idle', city: '', state: '', localities: [], message: '', pin: '' });
    citySourceRef.current = 'empty';
    stateSourceRef.current = 'empty';
  };

  const handleOpenAddAddressForm = () => {
    resetAddressForm();
    setShowNewAddressForm(true);
  };

  const handleEditAddress = (addr) => {
    setEditingAddressId(addr.id);
    citySourceRef.current = addr.city ? 'manual' : 'empty';
    stateSourceRef.current = addr.state ? 'manual' : 'empty';
    setNewAddress({
      fullName: addr.fullName || '',
      phone: addr.phone || '',
      pincode: addr.pincode || '',
      streetAddress: addr.streetAddress || '',
      city: addr.city || '',
      state: addr.state || '',
      landmark: addr.landmark || '',
      addressType: normalizeAddressType(addr.addressType),
      latitude: addr.latitude ?? null,
      longitude: addr.longitude ?? null,
      isDefault: Boolean(addr.default),
    });
    setAddressErrors({});
    setAddressTouched({});
    setAddressFormError('');
    setShowNewAddressForm(true);
  };

  const handleConfirmDeleteAddress = async () => {
    if (!deleteConfirmAddress) return;
    const targetId = deleteConfirmAddress.id;
    setDeleteConfirmAddress(null);
    try {
      await api.deleteAddress(targetId);
      const remaining = addresses.filter((a) => a.id !== targetId);
      setAddresses(remaining);
      if (editingAddressId === targetId) {
        resetAddressForm();
        if (remaining.length > 0) {
          setShowNewAddressForm(false);
        }
      }
      if (remaining.length === 0) {
        setSelectedAddressId(null);
        resetAddressForm();
        setShowNewAddressForm(true);
      } else if (selectedAddressId === targetId) {
        const nextDefault = remaining.find((a) => a.default) || remaining[0];
        setSelectedAddressId(nextDefault.id);
      }
      setAddressActionError('');
    } catch (err) {
      setAddressActionError(err.message || 'Failed to delete address. Please try again.');
    }
  };

  const handleLocationConfirmed = (loc) => {
    const populatedFields = [];
    setNewAddress((prev) => {
      const next = {
        ...prev,
        latitude: loc.latitude,
        longitude: loc.longitude,
      };
      if (loc.streetAddress) {
        next.streetAddress = loc.streetAddress;
        populatedFields.push('streetAddress');
      }
      if (loc.city) {
        next.city = loc.city;
        citySourceRef.current = 'map';
        populatedFields.push('city');
      }
      if (loc.state) {
        next.state = loc.state;
        stateSourceRef.current = 'map';
        populatedFields.push('state');
      }
      if (loc.pincode && isValidIndianPincode(loc.pincode)) {
        next.pincode = loc.pincode;
        populatedFields.push('pincode');
      }
      if (loc.landmark && !prev.landmark.trim()) {
        next.landmark = loc.landmark;
      }
      return next;
    });

    if (populatedFields.length > 0) {
      setAddressTouched((prev) => {
        const next = { ...prev };
        for (const f of populatedFields) next[f] = true;
        return next;
      });
      setAddressErrors((prev) => {
        const next = { ...prev };
        for (const f of populatedFields) next[f] = '';
        return next;
      });
    }
  };

  const handleSelectLocalitySuggestion = (locality) => {
    setNewAddress((prev) => {
      const next = { ...prev };
      if (!prev.landmark.trim()) {
        next.landmark = locality;
      } else if (!prev.streetAddress.toLowerCase().includes(locality.toLowerCase())) {
        next.streetAddress = prev.streetAddress.trim()
          ? `${prev.streetAddress.trim()}, ${locality}`
          : locality;
      }
      return next;
    });
  };

  const handleAddressChange = (field, value) => {
    if (field === 'city') {
      citySourceRef.current = value.trim() ? 'manual' : 'empty';
    } else if (field === 'state') {
      stateSourceRef.current = value.trim() ? 'manual' : 'empty';
    }
    setNewAddress((prev) => ({ ...prev, [field]: value }));
    if (addressTouched[field]) {
      const err = validateAddressField(field, value);
      setAddressErrors((prev) => ({ ...prev, [field]: err }));
    }
  };

  const handleAddressBlur = (field) => {
    setAddressTouched((prev) => ({ ...prev, [field]: true }));
    const err = validateAddressField(field, newAddress[field]);
    setAddressErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    if (isSavingAddress) return;
    const fields = ['fullName', 'phone', 'pincode', 'city', 'state', 'streetAddress'];
    const errors = {};
    const touched = {};
    let hasError = false;

    fields.forEach((f) => {
      touched[f] = true;
      const err = validateAddressField(f, newAddress[f]);
      if (err) {
        errors[f] = err;
        hasError = true;
      }
    });

    setAddressTouched(touched);
    setAddressErrors(errors);

    if (hasError) {
      return;
    }

    const payload = {
      fullName: newAddress.fullName.trim(),
      phone: newAddress.phone.trim(),
      pincode: newAddress.pincode.trim(),
      streetAddress: newAddress.streetAddress.trim(),
      city: newAddress.city.trim(),
      state: newAddress.state.trim(),
      landmark: newAddress.landmark.trim() || null,
      addressType: normalizeAddressType(newAddress.addressType),
      latitude: newAddress.latitude ?? null,
      longitude: newAddress.longitude ?? null,
      default: Boolean(newAddress.isDefault),
    };

    try {
      setIsSavingAddress(true);
      setAddressFormError('');
      if (editingAddressId) {
        const updated = await api.updateAddress(editingAddressId, payload);
        await loadAddresses();
        setSelectedAddressId(updated.id);
      } else {
        const saved = await api.addAddress(payload);
        await loadAddresses();
        setSelectedAddressId(saved.id);
      }
      setShowNewAddressForm(false);
      resetAddressForm();
      setAddressActionError('');
    } catch (err) {
      setAddressFormError(err.message || 'Failed to save address. Please try again.');
    } finally {
      setIsSavingAddress(false);
    }
  };

  // SuperCoins & Total calculations (synchronized with backend OrderPricing)
  const coinsDeduction = useSuperCoins ? Math.min(superCoinsBalance, 100) : 0;
  const finalCalculatedAmount = Math.max(0, (cart.finalTotal || 0) - coinsDeduction);
  const totalPayableAmount = finalCalculatedAmount;
  const coinsToEarn = Math.floor(finalCalculatedAmount * 0.04);

  const handleProceedToPayment = () => {
    if (!selectedAddressId || showNewAddressForm) {
      setAddressActionError(
        showNewAddressForm
          ? 'Please save or cancel the address form before proceeding to payment.'
          : 'Please select or add a delivery address to proceed.'
      );
      return;
    }
    setAddressActionError('');
    setActiveStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const validateUpiId = (val) => {
    const trimmed = (val || '').trim();
    if (!trimmed) return 'Please enter your UPI ID (e.g. name@bank)';
    if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(trimmed)) {
      return 'Enter a valid UPI ID (e.g. rahul.sharma@okaxis)';
    }
    return '';
  };

  const validateCardField = (field, val) => {
    const trimmed = (val || '').trim();
    if (field === 'cardHolder') {
      if (!trimmed) return 'Cardholder name is required';
      if (trimmed.length < 2) return 'Enter a valid cardholder name';
    } else if (field === 'cardNumber') {
      const digits = trimmed.replace(/\s+/g, '');
      if (!digits) return 'Card number is required';
      if (!/^\d{13,19}$/.test(digits)) return 'Enter a valid 13 to 19 digit card number';
    } else if (field === 'cardExpiry') {
      if (!trimmed) return 'Expiry date is required';
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(trimmed)) return 'Enter expiry in MM/YY format';
    } else if (field === 'cardCvv') {
      if (!trimmed) return 'CVV is required';
      if (!/^\d{3,4}$/.test(trimmed)) return 'Enter a valid 3 or 4 digit CVV';
    }
    return '';
  };

  const executeOrderPlacement = async () => {
    if (isSubmitting) return;
    if (paymentMethod === 'CARD' && !/^\d{4}$/.test((otpValue || '').trim())) {
      setOtpError('Please enter a valid 4-digit numeric OTP.');
      return;
    }
    setOtpError('');
    try {
      setIsSubmitting(true);
      setPaymentFailure(null);
      if (!orderIdempotencyKeyRef.current) {
        orderIdempotencyKeyRef.current = generateUuid();
      }
      // Place order via backend with UUID Idempotency-Key
      const order = await api.createOrder(
        selectedAddressId,
        paymentMethod,
        orderIdempotencyKeyRef.current
      );

      // Verify online payment via backend intent & signature (skip gateway for COD)
      if (order.paymentMethod && order.paymentMethod !== 'COD' && paymentMethod === 'COD') {
        throw new Error(
          `Order #${order.orderNumber || order.id} was already created for online payment. Please complete online payment or cancel it from My Orders.`
        );
      }

      if (paymentMethod !== 'COD') {
        const intent = await api.createPaymentIntent(order.id, paymentMethod);
        if (!intent?.mockSignature) {
          throw new Error(
            'Payment gateway signature is required. Complete verification through the live payment gateway or enable dev sandbox mode.'
          );
        }
        if (!paymentIdempotencyKeyRef.current) {
          paymentIdempotencyKeyRef.current = generateUuid();
        }
        await api.verifyPayment(
          order.id,
          intent.transactionId,
          intent.mockSignature,
          paymentIdempotencyKeyRef.current,
          intent.gatewayOrderId,
          paymentMethod
        );
      }

      orderIdempotencyKeyRef.current = null;
      paymentIdempotencyKeyRef.current = null;

      // SuperCoins Ledger & Balance Tracking
      const ledger = JSON.parse(localStorage.getItem('shopkart_coins_ledger') || '[]');
      let updatedCoins = superCoinsBalance;

      if (useSuperCoins && coinsDeduction > 0) {
        updatedCoins = Math.max(0, updatedCoins - coinsDeduction);
        ledger.unshift({
          id: 'TXN_' + Date.now() + '_RED',
          type: 'REDEEMED',
          amount: coinsDeduction,
          description: `Instant Discount on Order #${order.orderNumber || order.id}`,
          timestamp: new Date().toISOString(),
        });
      }

      if (coinsToEarn > 0) {
        updatedCoins = updatedCoins + coinsToEarn;
        ledger.unshift({
          id: 'TXN_' + Date.now() + '_EARN',
          type: 'EARNED',
          amount: coinsToEarn,
          description: `4% SuperCoins Earned on Order #${order.orderNumber || order.id}`,
          timestamp: new Date().toISOString(),
        });
      }

      localStorage.setItem('shopkart_supercoins', updatedCoins.toString());
      localStorage.setItem('shopkart_coins_ledger', JSON.stringify(ledger));
      window.dispatchEvent(new Event('shopkart_coins_updated'));

      await clearCart();
      setConfirmedOrder({
        ...order,
        paymentMethod,
        coinsEarned: coinsToEarn,
        coinsRedeemed: coinsDeduction,
      });
      setActiveStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Payment verification failed:', err);
      paymentIdempotencyKeyRef.current = null;
      const failRef = 'TXN_ERR_' + Math.floor(100000 + Math.random() * 900000);
      const failureReason = err.message || 'Payment processing was declined by the gateway. Please verify your payment credentials or select an alternative payment method.';
      setPaymentFailure({
        title: 'Payment Unsuccessful',
        reason: failureReason,
        message: failureReason,
        referenceId: failRef,
        amount: totalPayableAmount,
        paymentMethod,
        timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      });
    } finally {
      setIsSubmitting(false);
      setShowOtpModal(false);
    }
  };

  const handleRetryPayment = async () => {
    if (isSubmitting) return;
    setPaymentFailure(null);
    if (paymentMethod === 'CARD') {
      setShowOtpModal(true);
      return;
    }
    await executeOrderPlacement();
  };

  const handleChangePaymentMethod = () => {
    setPaymentFailure(null);
    setActiveStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToCartAction = () => {
    setPaymentFailure(null);
    orderIdempotencyKeyRef.current = null;
    paymentIdempotencyKeyRef.current = null;
    if (onBackToCart) {
      onBackToCart();
    } else if (onViewOrders) {
      onViewOrders();
    }
  };

  const handleScratchRevealed = () => {
    const creditedKey = `shopkart_scratch_credited_${confirmedOrder?.id || 'latest'}`;
    if (sessionStorage.getItem(creditedKey)) return;
    sessionStorage.setItem(creditedKey, 'true');

    const bonus = 50;
    const currentCoins = parseInt(localStorage.getItem('shopkart_supercoins') || '120', 10);
    const updated = currentCoins + bonus;
    localStorage.setItem('shopkart_supercoins', updated.toString());

    const ledger = JSON.parse(localStorage.getItem('shopkart_coins_ledger') || '[]');
    ledger.unshift({
      id: 'TXN_' + Date.now(),
      type: 'SCRATCH_BONUS',
      amount: bonus,
      description: 'Mystery Scratch Card Reward (Promo: SHOPKART200)',
      timestamp: new Date().toISOString(),
    });
    localStorage.setItem('shopkart_coins_ledger', JSON.stringify(ledger));
    window.dispatchEvent(new Event('shopkart_coins_updated'));
  };

  const handlePlaceOrder = async () => {
    if (isSubmitting) return;
    if (paymentMethod === 'UPI') {
      const err = validateUpiId(upiId);
      if (err) {
        setUpiError(err);
        return;
      }
      setUpiError('');
      await executeOrderPlacement();
      return;
    }

    if (paymentMethod === 'COD') {
      if (enteredCaptcha.trim() !== captchaCode) {
        setCaptchaError('Incorrect captcha code. Please re-enter.');
        return;
      }
      await executeOrderPlacement();
      return;
    }

    if (paymentMethod === 'CARD') {
      const errs = {
        cardHolder: validateCardField('cardHolder', cardHolder),
        cardNumber: validateCardField('cardNumber', cardNumber),
        cardExpiry: validateCardField('cardExpiry', cardExpiry),
        cardCvv: validateCardField('cardCvv', cardCvv),
      };
      setCardErrors(errs);
      if (Object.values(errs).some(Boolean)) {
        return;
      }
      setShowOtpModal(true);
      return;
    }

    // Default Net Banking
    await executeOrderPlacement();
  };

  // STEP 3: ORDER CONFIRMED VIEW
  if (confirmedOrder || activeStep === 3) {
    const orderData = confirmedOrder || {
      orderNumber: 'OD894102931',
      trackingNumber: 'SK982741029',
      finalAmount: finalCalculatedAmount,
      paymentMethod,
      coinsEarned: coinsToEarn,
    };

    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {/* Order Success Banner */}
        <div className="bg-white rounded-xs shadow-md border border-gray-200 p-8 text-center space-y-4">
          <div className="w-16 h-16 bg-green-100 text-sk-green rounded-full flex items-center justify-center mx-auto">
            <CheckCircle className="w-10 h-10" />
          </div>
          <h2 className="text-2xl font-black text-gray-900 tracking-tight">
            Order Placed Successfully!
          </h2>
          <p className="text-xs text-gray-600 max-w-md mx-auto">
            Thank you for shopping on ShopKart. Your order has been placed and is currently being packed by our verified fulfillment center.
          </p>

          {/* Key Details Card */}
          <div className="bg-gray-50 border border-gray-200 rounded-xs p-4 max-w-md mx-auto text-xs text-left space-y-2">
            <div className="flex justify-between">
              <span className="text-gray-500">Order ID:</span>
              <span className="font-bold text-gray-900">{orderData.orderNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Tracking Number:</span>
              <span className="font-bold text-blue-600">{orderData.trackingNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Amount Paid:</span>
              <span className="font-bold text-gray-900">
                ₹{orderData.finalAmount?.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Payment Mode:</span>
              <span className="font-semibold text-gray-800">{orderData.paymentMethod}</span>
            </div>
            <div className="flex justify-between border-t border-gray-200 pt-2">
              <span className="text-sk-muted">SuperCoins Earned:</span>
              <span className="font-bold text-amber-700 flex items-center gap-1">
                <Award className="w-3.5 h-3.5" /> +{orderData.coinsEarned ?? 0} SuperCoins Credited
              </span>
            </div>
            <div className="flex justify-between border-t border-gray-200 pt-2">
              <span className="text-gray-500">Estimated Delivery:</span>
              <span className="font-bold text-sk-green">Tomorrow by 9:00 PM</span>
            </div>
          </div>

          {/* Post-Purchase Gamification Scratch Card (Agent 11) */}
          <div className="pt-4 max-w-md mx-auto">
            <ScratchCard
              promoCode="SHOPKART200"
              discountText="₹200 Instant Off on Your Next Purchase"
              coinsBonus={50}
              onRevealed={handleScratchRevealed}
            />
          </div>

          {/* Action CTAs */}
          <div className="flex justify-center gap-4 pt-4">
            <button
              onClick={() => onOrderPlaced && onOrderPlaced(orderData.id || 1)}
              className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold text-xs uppercase px-6 py-2.5 rounded-xs shadow-xs transition cursor-pointer"
            >
              Track Order Live
            </button>
            <button
              onClick={onViewOrders}
              className="bg-white border border-gray-300 hover:bg-gray-50 text-gray-800 font-bold text-xs uppercase px-6 py-2.5 rounded-xs transition cursor-pointer"
            >
              My Orders
            </button>
          </div>
        </div>
      </div>
    );
  }

  // EMPTY CART CHECK
  if (!cart.items || cart.items.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-xs p-10 border border-gray-200 shadow-xs space-y-4">
          <Package className="w-16 h-16 text-gray-300 mx-auto" />
          <h2 className="text-xl font-bold text-gray-800">Your shopping cart is empty</h2>
          <p className="text-xs text-gray-500">
            Please add products to your cart before proceeding to checkout.
          </p>
          <button
            onClick={onViewOrders}
            className="bg-sk-navy text-white font-bold text-xs px-6 py-2.5 rounded-xs cursor-pointer uppercase"
          >
            View My Orders
          </button>
        </div>
      </div>
    );
  }

  const selectedAddr = addresses.find((a) => a.id === selectedAddressId);

  return (
    <div className="w-full max-w-[1280px] mx-auto px-3 md:px-6 py-6">
      {/* 3-Step Checkout Stepper Header */}
      <div className="bg-white p-3 sm:p-4 rounded-xs border border-gray-200 shadow-xs mb-6">
        <div className="flex items-center justify-between max-w-2xl mx-auto text-[10px] sm:text-xs font-bold uppercase tracking-wide sm:tracking-wider">
          <button
            type="button"
            onClick={() => setActiveStep(1)}
            className={`flex items-center gap-1.5 sm:gap-2 cursor-pointer shrink-0 ${
              activeStep >= 1 ? 'text-sk-navy' : 'text-sk-muted'
            }`}
          >
            <span
              className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[11px] sm:text-xs text-white shrink-0 ${
                activeStep > 1 ? 'bg-sk-green' : 'bg-sk-navy'
              }`}
            >
              {activeStep > 1 ? <Check className="w-3.5 h-3.5" /> : '1'}
            </span>
            <span>DELIVERY ADDRESS</span>
          </button>

          <div className="h-0.5 flex-1 mx-2 sm:mx-4 bg-gray-200 min-w-[12px]">
            <div
              className={`h-full bg-sk-navy transition-all duration-300 ${
                activeStep >= 2 ? 'w-full' : 'w-0'
              }`}
            />
          </div>

          <div
            className={`flex items-center gap-1.5 sm:gap-2 shrink-0 ${
              activeStep >= 2 ? 'text-sk-navy' : 'text-sk-muted'
            }`}
          >
            <span
              className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[11px] sm:text-xs text-white shrink-0 ${
                activeStep === 2 ? 'bg-sk-navy' : activeStep > 2 ? 'bg-sk-green' : 'bg-sk-muted'
              }`}
            >
              2
            </span>
            <span>PAYMENT</span>
          </div>

          <div className="h-0.5 flex-1 mx-2 sm:mx-4 bg-gray-200 min-w-[12px]">
            <div
              className={`h-full bg-sk-navy transition-all duration-300 ${
                activeStep === 3 ? 'w-full' : 'w-0'
              }`}
            />
          </div>

          <div
            className={`flex items-center gap-1.5 sm:gap-2 shrink-0 ${
              activeStep === 3 ? 'text-sk-green' : 'text-sk-muted'
            }`}
          >
            <span
              className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[11px] sm:text-xs text-white shrink-0 ${
                activeStep === 3 ? 'bg-sk-green' : 'bg-sk-muted'
              }`}
            >
              3
            </span>
            <span>CONFIRM</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Active Step Details */}
        <div className="lg:col-span-8 space-y-4">
          {/* STEP 1: DELIVERY ADDRESS */}
          {activeStep === 1 && (
            <div className="bg-white rounded-xs shadow-xs border border-gray-200 overflow-hidden">
              <div className="p-4 bg-sk-navy text-white flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-white text-sk-navy text-xs font-bold flex items-center justify-center">
                    1
                  </span>
                  <span className="font-bold text-sm uppercase">DELIVERY ADDRESS</span>
                </div>
                {addresses.length > 0 && (
                  <span className="text-[11px] text-blue-100 font-medium">
                    {addresses.length} saved {addresses.length === 1 ? 'address' : 'addresses'}
                  </span>
                )}
              </div>

              <div className="p-4 space-y-3">
                {addresses.length > 0 && (
                  <div className="space-y-2.5">
                    {addresses.map((addr) => {
                      const isSelected = selectedAddressId === addr.id;
                      const isPinned = hasGeoCoordinates(addr);
                      const typeLabel = normalizeAddressType(addr.addressType);
                      return (
                        <div
                          key={addr.id}
                          className={`p-3.5 rounded-xs border transition ${
                            isSelected
                              ? 'bg-blue-50/70 border-sk-navy shadow-xs'
                              : 'bg-white border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                              <input
                                type="radio"
                                name="address"
                                checked={isSelected}
                                onChange={() => {
                                  setSelectedAddressId(addr.id);
                                  setAddressActionError('');
                                }}
                                className="mt-1 text-sk-navy focus:ring-2 focus:ring-sk-navy shrink-0"
                              />
                              <div className="flex-1 text-xs min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                  <span className="font-bold text-gray-900 text-sm">{addr.fullName}</span>
                                  <span className="bg-gray-200 text-gray-800 text-[10px] font-bold px-1.5 py-0.5 rounded uppercase">
                                    {typeLabel}
                                  </span>
                                  {addr.default && (
                                    <span className="bg-blue-100 text-sk-navy text-[10px] font-bold px-1.5 py-0.5 rounded uppercase">
                                      DEFAULT
                                    </span>
                                  )}
                                  {isPinned && (
                                    <span className="inline-flex items-center gap-1 bg-sk-green-light text-sk-green text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      <MapPin className="w-3 h-3 shrink-0" />
                                      <span>Map Pinned</span>
                                    </span>
                                  )}
                                </div>
                                <p className="text-sk-muted font-semibold font-mono text-[11px]">
                                  {formatIndianMobile(addr.phone)}
                                </p>
                                <p className="text-gray-700 leading-relaxed break-words">
                                  {addr.streetAddress}
                                  {addr.landmark && addr.landmark.trim()
                                    ? `, ${/^\s*near\b/i.test(addr.landmark) ? addr.landmark.trim() : `Near ${addr.landmark.trim()}`}`
                                    : ''}, {addr.city}, {addr.state} -{' '}
                                  <span className="font-bold font-mono">{addr.pincode}</span>
                                </p>
                              </div>
                            </label>

                            <div className="flex items-center gap-2 sm:flex-col sm:items-end shrink-0 pl-6 sm:pl-0">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleEditAddress(addr)}
                                  aria-label={`Edit address for ${addr.fullName}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-sk-navy hover:text-sk-navy-dark px-2 py-1 rounded-xs hover:bg-blue-100/70 transition cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmAddress(addr)}
                                  aria-label={`Delete address for ${addr.fullName}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:text-rose-800 px-2 py-1 rounded-xs hover:bg-rose-50 transition cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete</span>
                                </button>
                              </div>

                              {isSelected && !showNewAddressForm && (
                                <button
                                  type="button"
                                  onClick={handleProceedToPayment}
                                  className="bg-sk-orange hover:bg-sk-orange-hover text-white font-bold text-[11px] uppercase px-3.5 py-1.5 rounded-xs shadow-xs transition cursor-pointer"
                                >
                                  Deliver Here
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add New Address Toggle */}
                {!showNewAddressForm ? (
                  <button
                    type="button"
                    onClick={handleOpenAddAddressForm}
                    className="w-full text-left py-3 px-3 border border-dashed border-sk-navy/40 rounded-xs text-xs font-bold text-sk-navy hover:bg-blue-50/50 hover:border-sk-navy flex items-center gap-2 transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> + Add a New Address
                  </button>
                ) : (
                  <form onSubmit={handleSaveAddress} noValidate className="p-3.5 sm:p-4 bg-gray-50 border border-gray-200 rounded-sm space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-gray-200">
                      <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wide">
                        {editingAddressId ? 'Edit Delivery Address' : 'Add a New Address'}
                      </h4>
                      <span className="text-[10px] text-sk-muted font-medium">* Required fields</span>
                    </div>

                    {addressFormError && (
                      <div role="alert" className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{addressFormError}</span>
                      </div>
                    )}

                    {/* Interactive GPS & Map Doorstep Picker */}
                    <LocationPickerMap
                      key={editingAddressId || 'new'}
                      initialLatitude={newAddress.latitude}
                      initialLongitude={newAddress.longitude}
                      onConfirmLocation={handleLocationConfirmed}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {/* Full Name */}
                      <div>
                        <label htmlFor="checkout-fullName" className="block text-[11px] font-bold text-gray-700 mb-1">
                          Full Name *
                        </label>
                        <div className="relative">
                          <input
                            id="checkout-fullName"
                            type="text"
                            placeholder="e.g. Rahul Sharma"
                            value={newAddress.fullName}
                            onChange={(e) => handleAddressChange('fullName', e.target.value)}
                            onBlur={() => handleAddressBlur('fullName')}
                            aria-invalid={Boolean(addressTouched.fullName && addressErrors.fullName)}
                            aria-describedby={addressTouched.fullName && addressErrors.fullName ? 'checkout-fullName-err' : undefined}
                            className={`w-full p-2.5 border rounded-xs text-xs transition pr-8 ${
                              addressTouched.fullName && addressErrors.fullName
                                ? 'border-rose-500 bg-rose-50/20 text-rose-900 focus:outline-none focus:ring-1 focus:ring-rose-500'
                                : addressTouched.fullName && !addressErrors.fullName && newAddress.fullName
                                ? 'border-sk-green bg-green-50/20 text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-green'
                                : 'border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-navy'
                            }`}
                          />
                          {addressTouched.fullName && !addressErrors.fullName && newAddress.fullName && (
                            <Check className="w-4 h-4 text-sk-green absolute right-2.5 top-1/2 -translate-y-1/2" />
                          )}
                        </div>
                        {addressTouched.fullName && addressErrors.fullName && (
                          <p id="checkout-fullName-err" className="text-[10px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>{addressErrors.fullName}</span>
                          </p>
                        )}
                      </div>

                      {/* Phone Number */}
                      <div>
                        <label htmlFor="checkout-phone" className="block text-[11px] font-bold text-gray-700 mb-1">
                          10-digit Mobile Number *
                        </label>
                        <div className="relative">
                          <input
                            id="checkout-phone"
                            type="tel"
                            maxLength={10}
                            placeholder="e.g. 9876543210"
                            value={newAddress.phone}
                            onChange={(e) => handleAddressChange('phone', e.target.value.replace(/\D/g, '').slice(0, 10))}
                            onBlur={() => handleAddressBlur('phone')}
                            aria-invalid={Boolean(addressTouched.phone && addressErrors.phone)}
                            aria-describedby={addressTouched.phone && addressErrors.phone ? 'checkout-phone-err' : undefined}
                            className={`w-full p-2.5 border rounded-xs text-xs transition pr-8 font-mono ${
                              addressTouched.phone && addressErrors.phone
                                ? 'border-rose-500 bg-rose-50/20 text-rose-900 focus:outline-none focus:ring-1 focus:ring-rose-500'
                                : addressTouched.phone && !addressErrors.phone && newAddress.phone
                                ? 'border-sk-green bg-green-50/20 text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-green'
                                : 'border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-navy'
                            }`}
                          />
                          {addressTouched.phone && !addressErrors.phone && newAddress.phone && (
                            <Check className="w-4 h-4 text-sk-green absolute right-2.5 top-1/2 -translate-y-1/2" />
                          )}
                        </div>
                        {addressTouched.phone && addressErrors.phone && (
                          <p id="checkout-phone-err" className="text-[10px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>{addressErrors.phone}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      {/* Pincode */}
                      <div>
                        <label htmlFor="checkout-pincode" className="block text-[11px] font-bold text-gray-700 mb-1">
                          6-digit PIN Code *
                        </label>
                        <div className="relative">
                          <input
                            id="checkout-pincode"
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            placeholder="e.g. 201310"
                            value={newAddress.pincode}
                            onChange={(e) => handleAddressChange('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                            onBlur={() => handleAddressBlur('pincode')}
                            aria-invalid={Boolean(addressTouched.pincode && addressErrors.pincode)}
                            aria-describedby={addressTouched.pincode && addressErrors.pincode ? 'checkout-pincode-err' : undefined}
                            className={`w-full p-2.5 border rounded-xs text-xs transition pr-8 font-mono ${
                              addressTouched.pincode && addressErrors.pincode
                                ? 'border-rose-500 bg-rose-50/20 text-rose-900 focus:outline-none focus:ring-1 focus:ring-rose-500'
                                : addressTouched.pincode && !addressErrors.pincode && newAddress.pincode
                                ? 'border-sk-green bg-green-50/20 text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-green'
                                : 'border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-navy'
                            }`}
                          />
                          {pinLookupState.status === 'loading' ? (
                            <Loader2 className="w-4 h-4 text-sk-navy animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
                          ) : (
                            addressTouched.pincode &&
                            !addressErrors.pincode &&
                            newAddress.pincode && (
                              <Check className="w-4 h-4 text-sk-green absolute right-2.5 top-1/2 -translate-y-1/2" />
                            )
                          )}
                        </div>
                        {addressTouched.pincode && addressErrors.pincode && (
                          <p id="checkout-pincode-err" className="text-[10px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>{addressErrors.pincode}</span>
                          </p>
                        )}
                      </div>

                      {/* City */}
                      <div>
                        <label htmlFor="checkout-city" className="block text-[11px] font-bold text-gray-700 mb-1">
                          City / District *
                        </label>
                        <div className="relative">
                          <input
                            id="checkout-city"
                            type="text"
                            placeholder="e.g. Greater Noida"
                            value={newAddress.city}
                            onChange={(e) => handleAddressChange('city', e.target.value)}
                            onBlur={() => handleAddressBlur('city')}
                            aria-invalid={Boolean(addressTouched.city && addressErrors.city)}
                            aria-describedby={addressTouched.city && addressErrors.city ? 'checkout-city-err' : undefined}
                            className={`w-full p-2.5 border rounded-xs text-xs transition pr-8 ${
                              addressTouched.city && addressErrors.city
                                ? 'border-rose-500 bg-rose-50/20 text-rose-900 focus:outline-none focus:ring-1 focus:ring-rose-500'
                                : addressTouched.city && !addressErrors.city && newAddress.city
                                ? 'border-sk-green bg-green-50/20 text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-green'
                                : 'border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-navy'
                            }`}
                          />
                          {addressTouched.city && !addressErrors.city && newAddress.city && (
                            <Check className="w-4 h-4 text-sk-green absolute right-2.5 top-1/2 -translate-y-1/2" />
                          )}
                        </div>
                        {addressTouched.city && addressErrors.city && (
                          <p id="checkout-city-err" className="text-[10px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>{addressErrors.city}</span>
                          </p>
                        )}
                      </div>

                      {/* State */}
                      <div>
                        <label htmlFor="checkout-state" className="block text-[11px] font-bold text-gray-700 mb-1">
                          State *
                        </label>
                        <div className="relative">
                          <input
                            id="checkout-state"
                            type="text"
                            placeholder="e.g. Uttar Pradesh"
                            value={newAddress.state}
                            onChange={(e) => handleAddressChange('state', e.target.value)}
                            onBlur={() => handleAddressBlur('state')}
                            aria-invalid={Boolean(addressTouched.state && addressErrors.state)}
                            aria-describedby={addressTouched.state && addressErrors.state ? 'checkout-state-err' : undefined}
                            className={`w-full p-2.5 border rounded-xs text-xs transition pr-8 ${
                              addressTouched.state && addressErrors.state
                                ? 'border-rose-500 bg-rose-50/20 text-rose-900 focus:outline-none focus:ring-1 focus:ring-rose-500'
                                : addressTouched.state && !addressErrors.state && newAddress.state
                                ? 'border-sk-green bg-green-50/20 text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-green'
                                : 'border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-navy'
                            }`}
                          />
                          {addressTouched.state && !addressErrors.state && newAddress.state && (
                            <Check className="w-4 h-4 text-sk-green absolute right-2.5 top-1/2 -translate-y-1/2" />
                          )}
                        </div>
                        {addressTouched.state && addressErrors.state && (
                          <p id="checkout-state-err" className="text-[10px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>{addressErrors.state}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    {/* PIN Serviceability Badge & Locality Suggestions */}
                    {pinLookupState.status === 'success' && (
                      <div className="space-y-2">
                        <div
                          role="status"
                          className="p-2.5 bg-sk-green-light border border-green-200 text-sk-green rounded-xs text-[11px] font-semibold flex flex-wrap items-center gap-2"
                        >
                          <Truck className="w-4 h-4 shrink-0" />
                          <span>
                            Deliverable to {pinLookupState.city}, {pinLookupState.state} • Est. Delivery in 2–4 days • Cash on Delivery available
                          </span>
                        </div>

                        {pinLookupState.localities.length > 0 && (
                          <div className="space-y-1">
                            <span className="block text-[10px] font-bold text-sk-muted uppercase tracking-wide">
                              Nearby Locality / Area Suggestions (tap to fill):
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {pinLookupState.localities.slice(0, 6).map((loc) => (
                                <button
                                  type="button"
                                  key={loc}
                                  onClick={() => handleSelectLocalitySuggestion(loc)}
                                  className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white border border-gray-300 text-gray-700 hover:border-sk-navy hover:text-sk-navy hover:bg-blue-50/50 transition cursor-pointer"
                                >
                                  {loc}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {(pinLookupState.status === 'invalid' || pinLookupState.status === 'unavailable') && (
                      <div
                        role="status"
                        className={`p-2.5 rounded-xs text-[11px] font-medium flex items-center gap-2 border ${
                          pinLookupState.status === 'invalid'
                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                            : 'bg-blue-50 border-blue-200 text-sk-navy'
                        }`}
                      >
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{pinLookupState.message}</span>
                      </div>
                    )}

                    {/* Street Address */}
                    <div>
                      <label htmlFor="checkout-streetAddress" className="block text-[11px] font-bold text-gray-700 mb-1">
                        Street Address / House No. / Flat *
                      </label>
                      <div className="relative">
                        <textarea
                          id="checkout-streetAddress"
                          placeholder="Flat/House No., Building Name, Street/Sector"
                          value={newAddress.streetAddress}
                          onChange={(e) => handleAddressChange('streetAddress', e.target.value)}
                          onBlur={() => handleAddressBlur('streetAddress')}
                          aria-invalid={Boolean(addressTouched.streetAddress && addressErrors.streetAddress)}
                          aria-describedby={addressTouched.streetAddress && addressErrors.streetAddress ? 'checkout-street-err' : undefined}
                          rows={2}
                          className={`w-full p-2.5 border rounded-xs text-xs transition pr-8 ${
                            addressTouched.streetAddress && addressErrors.streetAddress
                              ? 'border-rose-500 bg-rose-50/20 text-rose-900 focus:outline-none focus:ring-1 focus:ring-rose-500'
                              : addressTouched.streetAddress && !addressErrors.streetAddress && newAddress.streetAddress
                              ? 'border-sk-green bg-green-50/20 text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-green'
                              : 'border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-navy'
                          }`}
                        />
                        {addressTouched.streetAddress && !addressErrors.streetAddress && newAddress.streetAddress && (
                          <Check className="w-4 h-4 text-sk-green absolute right-2.5 top-3" />
                        )}
                      </div>
                      {addressTouched.streetAddress && addressErrors.streetAddress && (
                        <p id="checkout-street-err" className="text-[10px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span>{addressErrors.streetAddress}</span>
                        </p>
                      )}
                    </div>

                    {/* Optional Landmark */}
                    <div>
                      <label htmlFor="checkout-landmark" className="block text-[11px] font-bold text-gray-700 mb-1">
                        Landmark (Optional)
                      </label>
                      <input
                        id="checkout-landmark"
                        type="text"
                        placeholder="e.g. Near Apollo Hospital / Metro Gate 2"
                        value={newAddress.landmark}
                        onChange={(e) => handleAddressChange('landmark', e.target.value)}
                        className="w-full p-2.5 border border-gray-300 rounded-xs text-xs bg-white text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-navy"
                      />
                    </div>

                    {/* Address Type Selector & Default Toggle */}
                    <div className="space-y-2.5">
                      <span className="block text-[11px] font-bold text-gray-700">Address Type</span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        {[
                          { id: 'HOME', label: 'Home — All day delivery', icon: Home },
                          { id: 'WORK', label: 'Work — 10 AM to 5 PM', icon: Briefcase },
                          { id: 'OTHER', label: 'Other', icon: Tag },
                        ].map((option) => {
                          const Icon = option.icon;
                          const active = newAddress.addressType === option.id;
                          return (
                            <button
                              type="button"
                              key={option.id}
                              aria-pressed={active}
                              onClick={() => handleAddressChange('addressType', option.id)}
                              className={`p-2.5 rounded-xs border text-left font-semibold flex items-center gap-2 transition cursor-pointer ${
                                active
                                  ? 'border-sk-navy bg-blue-50 text-sk-navy ring-1 ring-sk-navy'
                                  : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5 shrink-0" />
                              <span className="text-[11px]">{option.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <label htmlFor="checkout-isDefault" className="inline-flex items-center gap-2 text-xs text-gray-700 cursor-pointer pt-1">
                        <input
                          id="checkout-isDefault"
                          type="checkbox"
                          checked={Boolean(newAddress.isDefault)}
                          onChange={(e) => handleAddressChange('isDefault', e.target.checked)}
                          className="w-4 h-4 text-sk-navy accent-sk-navy rounded"
                        />
                        <span className="font-medium">Make this my default delivery address</span>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button
                        type="submit"
                        disabled={isSavingAddress}
                        className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold text-xs px-5 py-2.5 rounded-xs transition shadow-xs cursor-pointer inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {isSavingAddress && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>
                          {isSavingAddress
                            ? 'Saving...'
                            : editingAddressId
                            ? 'Update & Deliver Here'
                            : 'Save & Deliver Here'}
                        </span>
                      </button>
                      {addresses.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowNewAddressForm(false);
                            resetAddressForm();
                          }}
                          className="text-xs font-bold text-gray-600 hover:text-gray-900 px-3 py-2 cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>
                )}

                {/* Continue CTA */}
                <div className="pt-3 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  {addressActionError ? (
                    <div role="alert" className="text-xs text-rose-700 font-semibold flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{addressActionError}</span>
                    </div>
                  ) : !selectedAddressId || showNewAddressForm ? (
                    <span className="text-[11px] text-sk-muted font-medium">
                      {showNewAddressForm
                        ? 'Save or cancel the address form to proceed to payment.'
                        : 'Select a saved delivery address to proceed.'}
                    </span>
                  ) : (
                    <div />
                  )}
                  <button
                    type="button"
                    onClick={handleProceedToPayment}
                    disabled={!selectedAddressId || showNewAddressForm}
                    className="bg-sk-orange hover:bg-sk-orange-hover text-white font-bold text-xs uppercase px-8 py-3 rounded-xs shadow-md transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <span>PROCEED TO PAYMENT</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: PAYMENT METHOD */}
          {activeStep === 2 && (
            <div className="bg-white rounded-xs shadow-xs border border-gray-200 overflow-hidden">
              <div className="p-4 bg-sk-navy text-white flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-white text-sk-navy text-xs font-bold flex items-center justify-center">
                    2
                  </span>
                  <span className="font-bold text-sm uppercase">PAYMENT OPTIONS</span>
                  {selectedAddr && (
                    <span className="text-[11px] text-blue-100 hidden sm:inline font-normal">
                      • Deliver to: {selectedAddr.fullName} ({selectedAddr.pincode})
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setActiveStep(1)}
                  className="bg-white text-sk-navy font-bold text-xs px-3 py-1 rounded-xs cursor-pointer"
                >
                  Change Address
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-6">
                {/* SuperCoins Loyalty Redemption Toggle */}
                <div className="p-3.5 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-300 rounded-xs flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Award className="w-5 h-5 text-amber-700 shrink-0" />
                    <div>
                      <span className="text-xs font-bold text-gray-900 block">
                        Use SuperCoins Balance
                      </span>
                      <span className="text-[11px] text-gray-600">
                        You have {superCoinsBalance} SuperCoins available (1 Coin = ₹1)
                      </span>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useSuperCoins}
                      onChange={(e) => setUseSuperCoins(e.target.checked)}
                      className="w-4 h-4 text-sk-orange accent-sk-orange rounded"
                    />
                    <span className="text-xs font-bold text-amber-900">
                      Redeem {Math.min(superCoinsBalance, 100)} Coins (-₹{Math.min(superCoinsBalance, 100)})
                    </span>
                  </label>
                </div>

                {/* Gateway Tab Selectors */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'UPI', label: 'UPI / QR', icon: QrCode },
                    { id: 'CARD', label: 'Cards', icon: CreditCard },
                    { id: 'NET_BANKING', label: 'Net Banking', icon: Building2 },
                    { id: 'COD', label: 'Cash on Delivery', icon: Banknote },
                  ].map((gw) => {
                    const Icon = gw.icon;
                    return (
                      <button
                        type="button"
                        key={gw.id}
                        onClick={() => setPaymentMethod(gw.id)}
                        className={`p-3 rounded-xs border text-xs font-bold flex flex-col items-center justify-center gap-1.5 transition cursor-pointer ${
                          paymentMethod === gw.id
                            ? 'border-sk-navy bg-blue-50 text-sk-navy ring-1 ring-sk-navy'
                            : 'border-gray-200 text-gray-700 hover:border-gray-300'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                        <span>{gw.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* GATEWAY 1: UPI */}
                {paymentMethod === 'UPI' && (
                  <div className="p-4 bg-gray-50 border border-gray-200 rounded-xs space-y-4">
                    <div className="flex flex-col sm:flex-row items-center gap-6 justify-between">
                      {/* QR Code Mock */}
                      <div className="bg-white p-3 rounded-xs border border-gray-300 text-center shadow-xs">
                        <div className="w-32 h-32 bg-gray-100 flex items-center justify-center border border-dashed border-gray-400 mx-auto">
                          <QrCode className="w-24 h-24 text-gray-800" />
                        </div>
                        <span className="text-[10px] text-sk-muted font-semibold block mt-1">
                          Scan to pay with any UPI App
                        </span>
                      </div>

                      {/* UPI ID Form */}
                      <div className="flex-1 w-full space-y-3 min-w-0">
                        <label htmlFor="checkout-upi-id" className="block text-xs font-bold text-gray-700">
                          Enter VPA / UPI ID
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="checkout-upi-id"
                            type="text"
                            value={upiId}
                            onChange={(e) => {
                              setUpiId(e.target.value);
                              setUpiVerified(false);
                              if (upiError) setUpiError('');
                            }}
                            onBlur={() => setUpiError(validateUpiId(upiId))}
                            aria-invalid={Boolean(upiError)}
                            aria-describedby={upiError ? 'checkout-upi-id-err' : undefined}
                            placeholder="username@bank"
                            className={`flex-1 min-w-0 text-xs p-2.5 border rounded bg-white font-mono focus:outline-none focus:ring-1 ${
                              upiError
                                ? 'border-rose-500 focus:ring-rose-500'
                                : 'border-gray-300 focus:border-sk-navy focus:ring-sk-navy'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const err = validateUpiId(upiId);
                              if (err) {
                                setUpiError(err);
                                setUpiVerified(false);
                                return;
                              }
                              setUpiError('');
                              setUpiVerified(true);
                            }}
                            className="bg-sk-navy hover:bg-sk-navy-dark text-white text-xs font-bold px-4 py-2 rounded-xs cursor-pointer transition shrink-0"
                          >
                            Verify
                          </button>
                        </div>
                        {upiError && (
                          <p id="checkout-upi-id-err" className="text-[11px] text-rose-700 font-semibold flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{upiError}</span>
                          </p>
                        )}
                        {upiVerified && !upiError && (
                          <p className="text-xs font-bold text-sk-green flex items-center gap-1">
                            <Check className="w-4 h-4" /> Verified: Rahul Sharma (Axis Bank)
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2 pt-2">
                          {['GPay', 'PhonePe', 'Paytm', 'BHIM'].map((app) => (
                            <button
                              type="button"
                              key={app}
                              onClick={() => setSelectedUpiApp(app)}
                              className={`text-[11px] font-bold px-3 py-1.5 rounded-full border transition cursor-pointer ${
                                selectedUpiApp === app
                                  ? 'bg-sk-navy text-white border-sk-navy'
                                  : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
                              }`}
                            >
                              {app}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* GATEWAY 2: CREDIT / DEBIT CARD */}
                {paymentMethod === 'CARD' && (
                  <div className="p-4 bg-gray-50 border border-gray-200 rounded-xs space-y-4">
                    {/* Realistic ATM Card Mock */}
                    <div className="max-w-xs mx-auto bg-gradient-to-tr from-sk-navy to-sk-navy-dark text-white p-4 rounded-xl shadow-lg space-y-4 select-none">
                      <div className="flex justify-between items-center text-[10px] uppercase font-bold tracking-wider">
                        <span>ShopKart Platinum</span>
                        <span>VISA</span>
                      </div>
                      <div className="w-9 h-7 bg-amber-300/80 rounded-sm border border-amber-400" />
                      <p className="font-mono text-base tracking-widest text-center">
                        {cardNumber || '•••• •••• •••• ••••'}
                      </p>
                      <div className="flex justify-between text-[10px]">
                        <div>
                          <span className="text-gray-300 block">CARD HOLDER</span>
                          <span className="font-bold">{cardHolder}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-gray-300 block">EXPIRES</span>
                          <span className="font-bold">{cardExpiry}</span>
                        </div>
                      </div>
                    </div>

                    {/* Inputs */}
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="col-span-2">
                        <label htmlFor="checkout-card-holder" className="block text-gray-700 font-bold mb-1">Cardholder Name</label>
                        <input
                          id="checkout-card-holder"
                          type="text"
                          value={cardHolder}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCardHolder(val);
                            if (cardErrors.cardHolder) {
                              setCardErrors((prev) => ({ ...prev, cardHolder: validateCardField('cardHolder', val) }));
                            }
                          }}
                          onBlur={() =>
                            setCardErrors((prev) => ({ ...prev, cardHolder: validateCardField('cardHolder', cardHolder) }))
                          }
                          aria-invalid={Boolean(cardErrors.cardHolder)}
                          aria-describedby={cardErrors.cardHolder ? 'checkout-card-holder-err' : undefined}
                          className={`w-full p-2 border rounded bg-white uppercase font-bold focus:outline-none focus:ring-1 ${
                            cardErrors.cardHolder
                              ? 'border-rose-500 focus:ring-rose-500'
                              : 'border-gray-300 focus:border-sk-navy focus:ring-sk-navy'
                          }`}
                        />
                        {cardErrors.cardHolder && (
                          <p id="checkout-card-holder-err" className="text-[11px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{cardErrors.cardHolder}</span>
                          </p>
                        )}
                      </div>
                      <div className="col-span-2">
                        <label htmlFor="checkout-card-number" className="block text-gray-700 font-bold mb-1">Card Number</label>
                        <input
                          id="checkout-card-number"
                          type="text"
                          value={cardNumber}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCardNumber(val);
                            if (cardErrors.cardNumber) {
                              setCardErrors((prev) => ({ ...prev, cardNumber: validateCardField('cardNumber', val) }));
                            }
                          }}
                          onBlur={() =>
                            setCardErrors((prev) => ({ ...prev, cardNumber: validateCardField('cardNumber', cardNumber) }))
                          }
                          aria-invalid={Boolean(cardErrors.cardNumber)}
                          aria-describedby={cardErrors.cardNumber ? 'checkout-card-number-err' : undefined}
                          maxLength={19}
                          className={`w-full p-2 border rounded bg-white font-mono focus:outline-none focus:ring-1 ${
                            cardErrors.cardNumber
                              ? 'border-rose-500 focus:ring-rose-500'
                              : 'border-gray-300 focus:border-sk-navy focus:ring-sk-navy'
                          }`}
                        />
                        {cardErrors.cardNumber && (
                          <p id="checkout-card-number-err" className="text-[11px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{cardErrors.cardNumber}</span>
                          </p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="checkout-card-expiry" className="block text-gray-700 font-bold mb-1">Expiry (MM/YY)</label>
                        <input
                          id="checkout-card-expiry"
                          type="text"
                          value={cardExpiry}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCardExpiry(val);
                            if (cardErrors.cardExpiry) {
                              setCardErrors((prev) => ({ ...prev, cardExpiry: validateCardField('cardExpiry', val) }));
                            }
                          }}
                          onBlur={() =>
                            setCardErrors((prev) => ({ ...prev, cardExpiry: validateCardField('cardExpiry', cardExpiry) }))
                          }
                          aria-invalid={Boolean(cardErrors.cardExpiry)}
                          aria-describedby={cardErrors.cardExpiry ? 'checkout-card-expiry-err' : undefined}
                          maxLength={5}
                          className={`w-full p-2 border rounded bg-white focus:outline-none focus:ring-1 ${
                            cardErrors.cardExpiry
                              ? 'border-rose-500 focus:ring-rose-500'
                              : 'border-gray-300 focus:border-sk-navy focus:ring-sk-navy'
                          }`}
                        />
                        {cardErrors.cardExpiry && (
                          <p id="checkout-card-expiry-err" className="text-[11px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{cardErrors.cardExpiry}</span>
                          </p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="checkout-card-cvv" className="block text-gray-700 font-bold mb-1">CVV</label>
                        <input
                          id="checkout-card-cvv"
                          type="password"
                          value={cardCvv}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCardCvv(val);
                            if (cardErrors.cardCvv) {
                              setCardErrors((prev) => ({ ...prev, cardCvv: validateCardField('cardCvv', val) }));
                            }
                          }}
                          onBlur={() =>
                            setCardErrors((prev) => ({ ...prev, cardCvv: validateCardField('cardCvv', cardCvv) }))
                          }
                          aria-invalid={Boolean(cardErrors.cardCvv)}
                          aria-describedby={cardErrors.cardCvv ? 'checkout-card-cvv-err' : undefined}
                          maxLength={4}
                          className={`w-full p-2 border rounded bg-white focus:outline-none focus:ring-1 ${
                            cardErrors.cardCvv
                              ? 'border-rose-500 focus:ring-rose-500'
                              : 'border-gray-300 focus:border-sk-navy focus:ring-sk-navy'
                          }`}
                        />
                        {cardErrors.cardCvv && (
                          <p id="checkout-card-cvv-err" className="text-[11px] text-rose-700 font-semibold mt-1 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{cardErrors.cardCvv}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* GATEWAY 3: NET BANKING */}
                {paymentMethod === 'NET_BANKING' && (
                  <div className="p-4 bg-gray-50 border border-gray-200 rounded-xs space-y-3">
                    <span className="block text-xs font-bold text-gray-700">
                      Popular Supported Banks
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      {['HDFC', 'ICICI', 'State Bank of India', 'Axis Bank', 'Kotak', 'Punjab National'].map(
                        (b) => (
                          <button
                            type="button"
                            key={b}
                            onClick={() => setSelectedBank(b)}
                            className={`p-3 rounded border text-left font-bold transition cursor-pointer ${
                              selectedBank === b
                                ? 'border-sk-navy bg-blue-50 text-sk-navy'
                                : 'bg-white border-gray-200 text-gray-800 hover:border-gray-300'
                            }`}
                          >
                            {b}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )}

                {/* GATEWAY 4: CASH ON DELIVERY WITH CAPTCHA */}
                {paymentMethod === 'COD' && (
                  <div className="p-4 bg-gray-50 border border-gray-200 rounded-xs space-y-3">
                    <p className="text-xs text-gray-700">
                      Pay cash upon delivery at your doorstep. Please solve the security code challenge to confirm your booking.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="bg-amber-100 border-2 border-amber-300 px-4 py-2 font-mono font-black text-lg tracking-widest text-amber-900 select-none rounded">
                        {captchaCode}
                      </div>
                      <button
                        type="button"
                        onClick={generateCaptcha}
                        className="text-sk-muted hover:text-gray-800 p-1 cursor-pointer"
                        title="New Captcha"
                        aria-label="Generate new captcha"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                      <label htmlFor="checkout-cod-captcha" className="sr-only">
                        Enter 4-digit security code
                      </label>
                      <input
                        id="checkout-cod-captcha"
                        type="text"
                        value={enteredCaptcha}
                        onChange={(e) => {
                          setEnteredCaptcha(e.target.value);
                          if (captchaError) setCaptchaError('');
                        }}
                        aria-invalid={Boolean(captchaError)}
                        aria-describedby={captchaError ? 'checkout-cod-captcha-err' : undefined}
                        placeholder="Enter 4 digits"
                        maxLength={4}
                        className="w-28 text-xs p-2 border border-gray-300 rounded bg-white font-mono font-bold"
                      />
                    </div>
                    {captchaError && (
                      <p id="checkout-cod-captcha-err" className="text-xs text-red-700 font-bold">{captchaError}</p>
                    )}
                  </div>
                )}

                {/* Submit Order Action Button */}
                <div className="pt-2 flex justify-end">
                  <button
                    onClick={handlePlaceOrder}
                    disabled={isSubmitting}
                    className="w-full sm:w-auto bg-sk-orange hover:bg-sk-orange-hover text-white font-bold text-xs uppercase px-10 py-3.5 rounded-xs shadow-md transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? (
                      'Processing Order...'
                    ) : (
                      <>
                        <span>Pay ₹{totalPayableAmount.toLocaleString('en-IN')} & Confirm</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Order Price Summary */}
        <div className="lg:col-span-4 bg-white rounded-xs shadow-xs border border-gray-200 p-5 space-y-4">
          <h3 className="font-bold text-xs uppercase tracking-wider text-gray-500 pb-2 border-b border-gray-100">
            Price Details ({cart.totalItems} Items)
          </h3>

          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between text-gray-700">
              <span>Total MRP:</span>
              <span>₹{(cart.originalTotal || cart.finalTotal).toLocaleString('en-IN')}</span>
            </div>

            {cart.discountTotal > 0 && (
              <div className="flex justify-between text-sk-green font-semibold">
                <span>Discount on MRP:</span>
                <span>- ₹{cart.discountTotal.toLocaleString('en-IN')}</span>
              </div>
            )}

            {useSuperCoins && (
              <div className="flex justify-between text-sk-green font-semibold">
                <span>SuperCoins Redemption:</span>
                <span>- ₹{coinsDeduction}</span>
              </div>
            )}

            <div className="flex justify-between text-gray-700">
              <span>Delivery Charges:</span>
              <span className="text-sk-green font-semibold">
                {cart.deliveryFee === 0 ? 'FREE' : `₹${cart.deliveryFee}`}
              </span>
            </div>

            <div className="flex justify-between text-gray-500 text-[11px]">
              <span>Taxes & GST (18% included):</span>
              <span>₹{Math.round((cart.finalTotal || 0) * 0.18 / 1.18).toLocaleString('en-IN')}</span>
            </div>

            <div className="border-t border-dashed border-gray-300 pt-3 flex justify-between text-sm font-black text-gray-900">
              <span>Total Payable Amount:</span>
              <span>₹{totalPayableAmount.toLocaleString('en-IN')}</span>
            </div>
          </div>

          {/* Reward Earning Callout */}
          <div className="p-3 bg-amber-50 rounded-xs border border-amber-200 flex items-center gap-2 text-xs font-bold text-amber-900">
            <Award className="w-4 h-4 text-amber-600 shrink-0" />
            <span>You will earn +{coinsToEarn} SuperCoins on this purchase!</span>
          </div>

          <div className="text-[11px] text-gray-500 space-y-1 pt-2 border-t border-gray-100">
            <div className="flex items-center gap-1.5 text-gray-600">
              <ShieldCheck className="w-4 h-4 text-sk-navy" />
              <span>Safe and Secure Payments. 100% Authentic Products.</span>
            </div>
          </div>
        </div>
      </div>

      {/* Card OTP Verification Simulation Modal */}
      {showOtpModal && (
        <div
          ref={otpModalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="otp-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmitting) setShowOtpModal(false);
          }}
        >
          <div className="bg-white rounded-xs shadow-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex justify-between items-center border-b pb-2">
              <span id="otp-modal-title" className="font-black text-sm text-sk-navy">Bank OTP Verification</span>
              <button
                type="button"
                onClick={() => setShowOtpModal(false)}
                aria-label="Close OTP verification modal"
                className="text-sk-muted hover:text-gray-800 cursor-pointer p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-600">
              A 4-digit verification code was sent to your registered mobile number ending with 8291.
            </p>
            <div>
              <label htmlFor="checkout-otp-input" className="block text-[11px] font-bold text-gray-700 mb-1">Enter OTP</label>
              <input
                ref={otpInputRef}
                id="checkout-otp-input"
                type="text"
                value={otpValue}
                onChange={(e) => {
                  setOtpValue(e.target.value);
                  if (otpError) setOtpError('');
                }}
                onBlur={() => {
                  if (!/^\d{4}$/.test((otpValue || '').trim())) {
                    setOtpError('Please enter a valid 4-digit numeric OTP.');
                  }
                }}
                aria-invalid={Boolean(otpError)}
                aria-describedby={otpError ? 'checkout-otp-input-err' : undefined}
                maxLength={4}
                className={`w-full text-center font-mono font-black text-lg p-2 border rounded tracking-widest focus:outline-none focus:ring-1 ${
                  otpError
                    ? 'border-rose-500 focus:ring-rose-500'
                    : 'border-gray-300 focus:ring-sk-navy'
                }`}
              />
              {otpError && (
                <p id="checkout-otp-input-err" className="text-[11px] text-rose-700 font-semibold mt-1 text-center">
                  {otpError}
                </p>
              )}
            </div>
            <button
              onClick={executeOrderPlacement}
              disabled={isSubmitting}
              className="w-full py-2.5 bg-sk-green hover:bg-emerald-700 text-white font-bold text-xs uppercase rounded-xs transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Verifying...' : 'Verify OTP & Authorize Payment'}
            </button>
          </div>
        </div>
      )}

      {/* SECURE PAYMENT PROCESSING OVERLAY */}
      {isSubmitting && (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 cursor-wait select-none"
        >
          <div className="bg-white rounded-lg shadow-2xl max-w-sm w-full p-6 text-center space-y-4">
            <div className="relative mx-auto w-16 h-16 flex items-center justify-center">
              <div className="w-16 h-16 rounded-full border-4 border-sk-navy/20 border-t-sk-navy animate-spin" />
              <Lock className="w-6 h-6 text-sk-navy absolute inset-0 m-auto" />
            </div>

            <div>
              <h3 className="text-base font-bold text-gray-900">
                Processing Secure Payment
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                Please do not refresh or close this window while your transaction is being processed.
              </p>
            </div>

            <div className="bg-gray-50 border border-gray-200 rounded p-3 text-xs flex items-center justify-between">
              <span className="text-gray-600 font-medium">Amount Payable:</span>
              <span className="font-extrabold text-sk-navy text-sm">
                ₹{totalPayableAmount.toLocaleString('en-IN')}
              </span>
            </div>

            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-sk-green">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>256-Bit Encrypted Payment Processing • PCI-DSS Compliant</span>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED PAYMENT FAILURE VIEW / MODAL */}
      {paymentFailure && (
        <div
          ref={failureModalRef}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="payment-failure-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-lg shadow-2xl max-w-md w-full p-6 space-y-5">
            {/* Header with Error Icon */}
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
                <AlertCircle className="w-7 h-7 text-rose-600" />
              </div>
              <div>
                <h3 id="payment-failure-title" className="text-lg font-bold text-gray-900">
                  Payment Unsuccessful
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  We could not complete your transaction at this moment.
                </p>
              </div>
            </div>

            {/* Error Reason Notice */}
            <div className="bg-rose-50 border border-rose-200 rounded-xs p-3 text-xs text-rose-800">
              <p className="font-semibold mb-1">Reason for Failure:</p>
              <p className="text-rose-700">{paymentFailure.reason || paymentFailure.message}</p>
            </div>

            {/* Transaction Metadata & Preserved Summary */}
            <div className="bg-gray-50 border border-gray-200 rounded-xs p-3.5 space-y-2 text-xs">
              <div className="flex justify-between items-center text-gray-600">
                <span>Transaction Ref ID:</span>
                <span className="font-mono font-bold text-gray-800 select-all">{paymentFailure.referenceId}</span>
              </div>
              <div className="flex justify-between items-center text-gray-600">
                <span>Payment Mode:</span>
                <span className="font-semibold text-gray-800">{paymentFailure.paymentMethod}</span>
              </div>
              <div className="flex justify-between items-center text-gray-600">
                <span>Attempted Amount:</span>
                <span className="font-bold text-gray-900">₹{paymentFailure.amount?.toLocaleString('en-IN')}</span>
              </div>
              <div className="pt-2 border-t border-gray-200 text-[11px] text-gray-600 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sk-green shrink-0" />
                <span>Your cart items and saved delivery address have been preserved. No money was deducted.</span>
              </div>
            </div>

            {/* Action Buttons: Retry Payment, Change Payment Method, Back to Cart */}
            <div className="space-y-2 pt-1">
              <button
                ref={failureRetryBtnRef}
                type="button"
                onClick={handleRetryPayment}
                disabled={isSubmitting}
                className={`w-full py-2.5 bg-sk-orange hover:bg-sk-orange-hover text-white text-xs font-bold uppercase rounded-xs transition shadow-xs flex items-center justify-center gap-2 ${
                  isSubmitting ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <RefreshCw className={`w-4 h-4 ${isSubmitting ? 'animate-spin' : ''}`} />
                <span>{isSubmitting ? 'Retrying...' : 'Retry Payment'}</span>
              </button>
              <button
                type="button"
                onClick={handleChangePaymentMethod}
                className="w-full py-2.5 bg-sk-navy hover:bg-sk-navy-dark text-white text-xs font-bold uppercase rounded-xs transition shadow-xs cursor-pointer flex items-center justify-center gap-2"
              >
                <CreditCard className="w-4 h-4" />
                <span>Change Payment Method</span>
              </button>
              <button
                type="button"
                onClick={handleBackToCartAction}
                className="w-full py-2 bg-transparent hover:bg-gray-100 text-gray-700 text-xs font-bold rounded-xs transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Cart</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteConfirmAddress)}
        title="Delete Delivery Address"
        message={
          deleteConfirmAddress
            ? `Remove saved address for ${deleteConfirmAddress.fullName} (${deleteConfirmAddress.pincode})?`
            : ''
        }
        confirmLabel="Delete Address"
        variant="danger"
        onConfirm={handleConfirmDeleteAddress}
        onCancel={() => setDeleteConfirmAddress(null)}
      />
    </div>
  );
}
