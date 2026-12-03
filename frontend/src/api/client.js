// API client connecting to Spring Boot backend (supports VITE_API_URL for Vercel/remote hosting)
const rawApiUrl = (import.meta.env?.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const API_ORIGIN = rawApiUrl.replace(/\/api$/, '');
export const BASE_URL = rawApiUrl
  ? rawApiUrl.endsWith('/api')
    ? rawApiUrl
    : `${rawApiUrl}/api`
  : '/api';

export function resolveAssetUrl(url) {
  if (typeof url !== 'string' || !API_ORIGIN) {
    return url;
  }
  return url.startsWith('/uploads/') ? `${API_ORIGIN}${url}` : url;
}

function normalizeMediaPayload(value) {
  if (!API_ORIGIN || value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return resolveAssetUrl(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeMediaPayload(item));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = normalizeMediaPayload(v);
    }
    return out;
  }
  return value;
}

export function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isPublicAuthEndpoint(endpoint) {
  const path = String(endpoint || '').split('?')[0].replace(/\/+$/, '');
  return path === '/auth/login' || path === '/auth/register' || path === '/auth/signup';
}

function getHeaders(endpoint) {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (!isPublicAuthEndpoint(endpoint)) {
    try {
      const token = localStorage.getItem('shopkart_token');
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    } catch {
      // ignore storage errors
    }
  }
  return headers;
}

function formatNormalizedErrorMessage(endpoint, status, data) {
  const isPublicAuth = isPublicAuthEndpoint(endpoint);

  if (status === 401) {
    if (isPublicAuth) {
      return { message: 'Invalid email or password', code: 'INVALID_CREDENTIALS' };
    }
    return { message: 'Your session has expired. Please log in again.', code: 'SESSION_EXPIRED' };
  }

  const rawMsg = typeof data?.message === 'string' ? data.message : '';
  const isRegister = String(endpoint || '').split('?')[0] === '/auth/register';
  if (
    status === 409 ||
    (status === 400 && isRegister && /already\s+(?:registered|exists)/i.test(rawMsg))
  ) {
    return {
      message: 'An account with this email already exists. Please log in instead.',
      code: 'EMAIL_EXISTS',
    };
  }

  if (status === 400 && data?.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
    const fieldMessages = Object.values(data.data)
      .filter((msg) => typeof msg === 'string' && msg.trim().length > 0);
    if (fieldMessages.length > 0) {
      return { message: fieldMessages.join('. '), code: 'VALIDATION_ERROR' };
    }
  }

  if (status >= 500) {
    return {
      message: 'Service temporarily unavailable. Please try again shortly.',
      code: 'SERVER_ERROR',
    };
  }

  return {
    message: rawMsg || `Request failed with status ${status}`,
    code: null,
  };
}

export async function apiRequest(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const timeoutMs = options.timeout || 15000;
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const externalSignal = options.signal;
  const handleExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    externalSignal.addEventListener('abort', handleExternalAbort, { once: true });
  }

  const mergedHeaders = {
    ...getHeaders(endpoint),
    ...(options.headers || {}),
  };
  if (isPublicAuthEndpoint(endpoint)) {
    delete mergedHeaders.Authorization;
    delete mergedHeaders.authorization;
  }

  const config = {
    ...options,
    signal: controller.signal,
    headers: mergedHeaders,
  };

  try {
    const response = await fetch(url, config);
    clearTimeout(timeoutId);

    // Centralized 401 handling strictly for expired or revoked JWT sessions (never on /auth/login or /auth/register)
    if (response.status === 401 && !isPublicAuthEndpoint(endpoint)) {
      try {
        localStorage.removeItem('shopkart_token');
        localStorage.removeItem('shopkart_user');
      } catch {
        // ignore storage errors
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('shopkart:auth_expired'));
      }
    }

    const contentType = response.headers?.get?.('content-type') || '';
    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const normalized = formatNormalizedErrorMessage(endpoint, response.status, data);
      const err = new Error(normalized.message);
      err.status = response.status;
      err.code = normalized.code;
      err.data = data;
      throw err;
    }

    if (response.status !== 204 && data === null && !contentType.includes('application/json')) {
      const invalidErr = new Error('Service temporarily unavailable. Please try again shortly.');
      invalidErr.status = 502;
      throw invalidErr;
    }

    const payload = data?.data !== undefined ? data.data : data;
    return normalizeMediaPayload(payload);
  } catch (error) {
    clearTimeout(timeoutId);
    if (error?.name === 'AbortError') {
      if (externalSignal?.aborted && !timedOut) {
        throw error;
      }
      const timeoutErr = new Error(`Request timed out after ${timeoutMs / 1000}s. Please check your connection.`);
      timeoutErr.status = 408;
      throw timeoutErr;
    }
    if (error instanceof TypeError && error.status === undefined) {
      const netErr = new Error('Unable to connect to the server. Please check your connection and try again.');
      netErr.status = 0;
      throw netErr;
    }
    throw error;
  } finally {
    if (externalSignal) {
      externalSignal.removeEventListener('abort', handleExternalAbort);
    }
  }
}

export const api = {
  // Auth
  login: (credentials) =>
    apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    }),
  register: (data) =>
    apiRequest('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getMe: () => apiRequest('/auth/me'),
  updateProfile: (data) =>
    apiRequest('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // Products & Categories
  getProducts: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, v);
    });
    return apiRequest(`/products?${query.toString()}`);
  },
  getProductById: (id) => apiRequest(`/products/${id}`),
  getFeaturedProducts: () => apiRequest('/products/featured'),
  getDeals: () => apiRequest('/products/deals'),
  getActiveFlashDeals: () => apiRequest('/deals/active'),
  getTopOffers: () => apiRequest('/products/top-offers'),
  getBrands: (categoryId) =>
    apiRequest(`/products/brands${categoryId ? `?categoryId=${categoryId}` : ''}`),
  getCategories: () => apiRequest('/categories'),

  // Cart
  getCart: () => apiRequest('/cart'),
  addToCart: (productId, quantity = 1) =>
    apiRequest('/cart/items', {
      method: 'POST',
      body: JSON.stringify({ productId, quantity }),
    }),
  updateCartQuantity: (itemId, quantity) =>
    apiRequest(`/cart/items/${itemId}`, {
      method: 'PUT',
      body: JSON.stringify({ quantity }),
    }),
  removeFromCart: (itemId) =>
    apiRequest(`/cart/items/${itemId}`, {
      method: 'DELETE',
    }),
  clearCart: () =>
    apiRequest('/cart/clear', {
      method: 'DELETE',
    }),

  // Orders
  getOrders: () => apiRequest('/orders'),
  getOrderById: (id) => apiRequest(`/orders/${id}`),
  createOrder: (addressId, paymentMethod, idempotencyKey = generateUuid()) =>
    apiRequest('/orders', {
      method: 'POST',
      headers: {
        'Idempotency-Key': idempotencyKey || generateUuid(),
      },
      body: JSON.stringify({ addressId, paymentMethod }),
    }),
  cancelOrder: (id, reason) =>
    apiRequest(`/orders/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  updateOrderStatus: (id, status, note) =>
    apiRequest(`/orders/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status, note }),
    }),

  // Payments
  createPaymentIntent: (orderId, paymentMethod) =>
    apiRequest('/payments/create-intent', {
      method: 'POST',
      body: JSON.stringify({ orderId, paymentMethod }),
    }),
  verifyPayment: (
    orderId,
    transactionId,
    signature = null,
    idempotencyKey = generateUuid(),
    gatewayOrderId = null,
    paymentMethod = null
  ) =>
    apiRequest('/payments/verify', {
      method: 'POST',
      headers: {
        'Idempotency-Key': idempotencyKey || generateUuid(),
      },
      body: JSON.stringify({
        orderId,
        transactionId,
        signature,
        gatewayOrderId,
        ...(paymentMethod ? { paymentMethod } : {}),
      }),
    }),

  // Addresses
  getAddresses: () => apiRequest('/addresses'),
  addAddress: (data) =>
    apiRequest('/addresses', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateAddress: (id, data) =>
    apiRequest(`/addresses/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deleteAddress: (id) =>
    apiRequest(`/addresses/${id}`, {
      method: 'DELETE',
    }),
  lookupPincode: (pincode, options = {}) =>
    apiRequest(`/addresses/pincode/${encodeURIComponent(pincode)}`, options),

  // Reviews
  getReviews: (productId) => apiRequest(`/products/${productId}/reviews`),
  addReview: (productId, data) =>
    apiRequest(`/products/${productId}/reviews`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Wishlist
  getWishlist: () => apiRequest('/wishlist'),
  toggleWishlist: (productId) =>
    apiRequest(`/wishlist/${productId}`, {
      method: 'POST',
    }),
  checkWishlist: (productId) => apiRequest(`/wishlist/check/${productId}`),

  // Notifications
  getNotifications: () => apiRequest('/notifications'),
  getUnreadNotificationsCount: () => apiRequest('/notifications/unread-count'),
  markNotificationRead: (id) =>
    apiRequest(`/notifications/${id}/read`, {
      method: 'PUT',
    }),
  markAllNotificationsRead: () =>
    apiRequest('/notifications/read-all', {
      method: 'PUT',
    }),

  // Seller
  getSellerProducts: () => apiRequest('/seller/products'),
  createSellerProduct: (data) =>
    apiRequest('/seller/products', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateSellerProduct: (id, data) =>
    apiRequest(`/seller/products/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deleteSellerProduct: (id) =>
    apiRequest(`/seller/products/${id}`, {
      method: 'DELETE',
    }),
  getSellerOrders: () => apiRequest('/orders/seller'),
  getSellerSubOrders: () => apiRequest('/orders/seller/sub-orders'),
  getOrderSubOrders: (orderId) => apiRequest(`/orders/${orderId}/sub-orders`),
  updateSubOrderStatus: (subOrderId, status, note) =>
    apiRequest(`/orders/sub-orders/${subOrderId}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status, note }),
    }),
  uploadSellerImage: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const token = localStorage.getItem('shopkart_token');
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(`${BASE_URL}/seller/upload`, {
        method: 'POST',
        headers,
        body: formData,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.status === 401) {
        localStorage.removeItem('shopkart_token');
        localStorage.removeItem('shopkart_user');
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('shopkart:auth_expired'));
        }
      }

      const contentType = res.headers?.get?.('content-type') || '';
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const err = new Error(data?.message || 'Failed to upload image');
        err.status = res.status;
        err.data = data;
        throw err;
      }
      if (res.status !== 204 && data === null && !contentType.includes('application/json')) {
        const invalidErr = new Error('Backend API did not return a JSON response');
        invalidErr.status = 502;
        throw invalidErr;
      }
      const payload = data?.data !== undefined ? data.data : data;
      return normalizeMediaPayload(payload);
    } catch (error) {
      clearTimeout(timeoutId);
      if (error?.name === 'AbortError') {
        const timeoutErr = new Error('Image upload timed out. Please try again.');
        timeoutErr.status = 408;
        throw timeoutErr;
      }
      throw error;
    }
  },
  getSellerDashboard: () => apiRequest('/seller/dashboard'),

  // Admin
  getAdminDashboard: () => apiRequest('/admin/dashboard'),
  getJdbcSalesSummary: (topLimit = 5) =>
    apiRequest(`/admin/reports/jdbc-sales-summary?topLimit=${topLimit}`),
  getAdminUsers: () => apiRequest('/admin/users'),
  updateUserRole: (id, role) =>
    apiRequest(`/admin/users/${id}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    }),
  toggleUserActive: (id) =>
    apiRequest(`/admin/users/${id}/toggle-active`, {
      method: 'PUT',
    }),
  getAdminAuditLogs: () => apiRequest('/admin/audit-logs'),
  getAdminLowStock: (threshold = 10) =>
    apiRequest(`/admin/inventory/low-stock?threshold=${threshold}`),
  updateProductStock: (id, stock) =>
    apiRequest(`/seller/products/${id}/stock`, {
      method: 'PUT',
      body: JSON.stringify({ stock }),
    }),
  updateAdminProductStock: (productId, stock) =>
    apiRequest(`/admin/inventory/${productId}/stock`, {
      method: 'PUT',
      body: JSON.stringify({ stock }),
    }),
  getAllOrders: (page = 0, size = 20) =>
    apiRequest(`/orders/all?page=${page}&size=${size}`),

  // Flash Deals (Admin)
  getAdminDeals: () => apiRequest('/admin/deals'),
  createAdminDeal: (data) =>
    apiRequest('/admin/deals', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  toggleAdminDeal: (id) =>
    apiRequest(`/admin/deals/${id}/toggle`, {
      method: 'PUT',
    }),
  deleteAdminDeal: (id) =>
    apiRequest(`/admin/deals/${id}`, {
      method: 'DELETE',
    }),

  // Sitewide Catalog Controls (Admin)
  getAdminCatalog: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, v);
    });
    return apiRequest(`/admin/catalog?${query.toString()}`);
  },
  updateAdminCatalogFlags: (productId, flags) =>
    apiRequest(`/admin/catalog/${productId}/flags`, {
      method: 'PUT',
      body: JSON.stringify(flags),
    }),
  deleteAdminCatalogProduct: (productId) =>
    apiRequest(`/admin/catalog/${productId}`, {
      method: 'DELETE',
    }),
};
