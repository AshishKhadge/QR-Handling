import React, { createContext, useContext, useEffect, useState } from 'react';
import api, {
  clearAuthToken,
  getAuthToken,
  pinTabAuthToken,
  setAuthToken,
} from '../services/api';
import { disconnectSocket, reconnectSocketWithToken } from '../services/socket';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [restaurant, setRestaurant] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [entitlements, setEntitlements] = useState(null);
  const [availablePlans, setAvailablePlans] = useState([]);
  const [subscriptionLock, setSubscriptionLock] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchSession = async () => {
    const token = getAuthToken();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      pinTabAuthToken(token);
      const { data } = await api.get('/auth/me');
      setUser(data.user);
      setRestaurant(data.restaurant || null);
      setSubscription(data.subscription || null);
      setEntitlements(data.entitlements || data.subscription?.entitlements || null);
      setAvailablePlans(data.availablePlans || []);
      if (data.subscription?.isExpired && data.user?.role !== 'super_admin') {
        setSubscriptionLock({
          code: data.subscription.accessCode || 'SUBSCRIPTION_EXPIRED',
          message: data.subscription.accessReason || 'Your subscription has expired.',
        });
      } else {
        setSubscriptionLock(null);
      }
      reconnectSocketWithToken(token);
    } catch {
      clearAuthToken();
      setUser(null);
      setRestaurant(null);
      setSubscription(null);
      setEntitlements(null);
      setSubscriptionLock(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSession();
  }, []);

  useEffect(() => {
    const handleExpired = (ev) => {
      if (user?.role === 'super_admin') return;
      setSubscriptionLock(
        ev?.detail || {
          code: 'SUBSCRIPTION_EXPIRED',
          message: 'Your subscription has expired. Please renew to continue.',
        }
      );
      setSubscription((prev) => (prev ? { ...prev, isExpired: true, daysLeft: 0 } : prev));
    };
    window.addEventListener('tableflow:subscription-expired', handleExpired);
    return () => window.removeEventListener('tableflow:subscription-expired', handleExpired);
  }, [user?.role]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    setAuthToken(data.token);
    setUser(data.user);
    setRestaurant(data.restaurant || null);
    reconnectSocketWithToken(data.token);
    await fetchSession();
    return data;
  };

  const registerRestaurant = async (payload) => {
    const { data } = await api.post('/auth/register-restaurant', payload);
    setAuthToken(data.token);
    setUser(data.user);
    setRestaurant(data.restaurant);
    setSubscription(data.subscription);
    reconnectSocketWithToken(data.token);
    await fetchSession();
    return data;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore
    }
    clearAuthToken();
    setUser(null);
    setRestaurant(null);
    setSubscription(null);
    setEntitlements(null);
    setSubscriptionLock(null);
    disconnectSocket();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        restaurant,
        subscription,
        entitlements,
        availablePlans,
        subscriptionLock,
        loading,
        login,
        registerRestaurant,
        logout,
        refreshSession: fetchSession,
        setRestaurant,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
