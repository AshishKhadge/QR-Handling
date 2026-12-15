import axios from 'axios';

export const TOKEN_KEY = 'tableflow_token';
const SESSION_CACHE_KEY = 'tableflow_session_cache';

export const getAuthToken = () =>
  sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);

export const setAuthToken = (token) => {
  if (!token) return;
  sessionStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(TOKEN_KEY, token);
};

export const pinTabAuthToken = (token) => {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
};

export const getCachedSession = () => {
  try {
    const raw = localStorage.getItem(SESSION_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const setCachedSession = (data) => {
  try {
    if (data?.user) {
      localStorage.setItem(
        SESSION_CACHE_KEY,
        JSON.stringify({
          user: data.user,
          restaurant: data.restaurant || null,
          subscription: data.subscription || null,
          entitlements: data.entitlements || data.subscription?.entitlements || null,
        })
      );
    }
  } catch {
    // ignore storage quota errors
  }
};

export const clearAuthToken = () => {
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(SESSION_CACHE_KEY);
};

const isVercelHost =
  typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
const ENV_API_BASE = (
  import.meta.env.VITE_API_URL || (isVercelHost ? 'https://tably-theta.vercel.app' : '')
)
  .trim()
  .replace(/\/$/, '');
const API_BASE_URL = ENV_API_BASE ? `${ENV_API_BASE}/api` : '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && getAuthToken()) {
      const url = error.config?.url || '';
      if (!url.includes('/auth/login')) {
        clearAuthToken();
      }
    } else if (error.response?.status === 402) {
      const url = error.config?.url || '';
      if (!url.includes('/public/')) {
        window.dispatchEvent(
          new CustomEvent('tableflow:subscription-expired', {
            detail: error.response?.data || {},
          })
        );
      }
    }
    return Promise.reject(error);
  }
);

export default api;
