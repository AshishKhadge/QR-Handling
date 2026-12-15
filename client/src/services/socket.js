import { io } from 'socket.io-client';

let socketInstance = null;
const processedEvents = new Set();

const isVercelHost =
  typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');

const EXPLICIT_SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || '').trim();
const SOCKET_URL = (
  EXPLICIT_SOCKET_URL ||
  import.meta.env.VITE_API_URL ||
  (isVercelHost ? 'https://tably-theta.vercel.app' : '/')
).trim();

// Vercel Serverless Functions do not host stateful WebSocket servers; skip opening broken wss:// connections there
export const isRealtimeSocketEnabled = () => {
  if (EXPLICIT_SOCKET_URL && !EXPLICIT_SOCKET_URL.includes('.vercel.app')) {
    return true;
  }
  if (isVercelHost || SOCKET_URL.includes('.vercel.app')) {
    return false;
  }
  return true;
};

const noopSocket = {
  connected: false,
  on: () => {},
  off: () => {},
  emit: () => {},
  connect: () => {},
  disconnect: () => {},
};

export const getSocket = (token = null) => {
  if (!isRealtimeSocketEnabled()) {
    return noopSocket;
  }
  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      auth: token ? { token } : {},
    });
  } else if (token) {
    socketInstance.auth = { token };
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
  }
  return socketInstance;
};

export const reconnectSocketWithToken = (token) => {
  if (!isRealtimeSocketEnabled()) return;
  if (socketInstance) {
    socketInstance.auth = token ? { token } : {};
    socketInstance.disconnect().connect();
  } else {
    getSocket(token);
  }
};

export const disconnectSocket = () => {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
  processedEvents.clear();
};

export const isDuplicateSocketEvent = (eventId) => {
  if (!eventId) return false;
  if (processedEvents.has(eventId)) return true;
  processedEvents.add(eventId);
  if (processedEvents.size > 500) {
    const first = processedEvents.values().next().value;
    processedEvents.delete(first);
  }
  return false;
};
