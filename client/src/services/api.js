import axios from 'axios';

const TOKEN_KEY = 'tableflow_token';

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

export const clearAuthToken = () => {
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
};

const api = axios.create({
  baseURL: '/api',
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
