import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => {
    try {
      return localStorage.getItem('shopkart_token');
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    try {
      localStorage.removeItem('shopkart_token');
      localStorage.removeItem('shopkart_user');
    } catch {
      // ignore storage errors
    }
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    const handleAuthExpired = () => {
      setToken(null);
      setUser(null);
    };
    window.addEventListener('shopkart:auth_expired', handleAuthExpired);
    return () => window.removeEventListener('shopkart:auth_expired', handleAuthExpired);
  }, []);

  useEffect(() => {
    let active = true;
    async function loadUser() {
      if (token) {
        try {
          const profile = await api.getMe();
          if (active) {
            setUser(profile);
          }
        } catch {
          if (active) {
            logout();
          }
        }
      }
      if (active) {
        setLoading(false);
      }
    }
    loadUser();
    return () => {
      active = false;
    };
  }, [token, logout]);

  const login = async (email, password) => {
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : email;
    const res = await api.login({ email: normalizedEmail, password });
    if (res?.token) {
      try {
        localStorage.setItem('shopkart_token', res.token);
      } catch {
        // ignore storage errors
      }
      setToken(res.token);
    }
    setUser({
      id: res.id,
      name: res.name,
      email: res.email,
      role: res.role,
      storeName: res.storeName,
    });
    return res;
  };

  const register = async (userData) => {
    const normalizedPayload = {
      ...userData,
      email: typeof userData?.email === 'string' ? userData.email.trim().toLowerCase() : userData?.email,
    };
    const res = await api.register(normalizedPayload);
    if (res?.token) {
      try {
        localStorage.setItem('shopkart_token', res.token);
      } catch {
        // ignore storage errors
      }
      setToken(res.token);
    }
    setUser({
      id: res.id,
      name: res.name,
      email: res.email,
      role: res.role,
      storeName: res.storeName,
    });
    return res;
  };

  // Demo user quick login - available ONLY in development
  const loginDemo = async (roleName) => {
    if (!import.meta.env.DEV) {
      throw new Error('Demo login is disabled in production environment');
    }
    const email =
      roleName === 'ADMIN'
        ? 'admin@shopkart.com'
        : roleName === 'SELLER'
        ? 'seller@shopkart.com'
        : 'buyer@shopkart.com';
    const password =
      roleName === 'ADMIN'
        ? 'admin123'
        : roleName === 'SELLER'
        ? 'seller123'
        : 'buyer123';
    return await login(email, password);
  };

  const value = {
    user,
    token,
    role: user?.role,
    isAuthenticated: !!user,
    isBuyer: user?.role === 'BUYER',
    isSeller: user?.role === 'SELLER',
    isAdmin: user?.role === 'ADMIN',
    login,
    register,
    logout,
    loginDemo,
    loading,
    refreshUser: async () => {
      if (token) {
        const profile = await api.getMe();
        setUser(profile);
      }
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
