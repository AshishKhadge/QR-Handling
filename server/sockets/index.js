import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';

let ioInstance = null;

export const initSocket = (httpServer) => {
  const allowedOrigins = (process.env.CLIENT_URL || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  ioInstance = new Server(httpServer, {
    cors: {
      origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      credentials: true,
    },
    pingInterval: 20000,
    pingTimeout: 25000,
  });

  ioInstance.on('connection', (socket) => {
    const token = socket.handshake.auth?.token;
    if (token) {
      try {
        const decoded = jwt.verify(
          token,
          process.env.JWT_SECRET || 'tableflow_super_secret_jwt_key_change_in_production_2026'
        );
        socket.user = decoded;
        const { id, role, restaurantId } = decoded;
        if (role === 'super_admin') {
          socket.join('super_admin');
        }
        if (restaurantId) {
          socket.join(`restaurant:${restaurantId}`);
          if (role === 'kitchen_staff') socket.join(`restaurant:${restaurantId}:kitchen`);
          if (role === 'waiter') {
            socket.join(`restaurant:${restaurantId}:waiter`);
            socket.join(`restaurant:${restaurantId}:waiter:${id}`);
          }
          if (role === 'receptionist') socket.join(`restaurant:${restaurantId}:receptionist`);
          if (role === 'restaurant_owner' || role === 'manager') {
            socket.join(`restaurant:${restaurantId}:owner`);
            socket.join(`restaurant:${restaurantId}:receptionist`);
            socket.join(`restaurant:${restaurantId}:kitchen`);
            socket.join(`restaurant:${restaurantId}:waiter`);
          }
        }
      } catch {
        // Customer sockets or expired tokens can still join public table rooms
      }
    }

    socket.on('join:table', ({ restaurantId, tableId }) => {
      if (restaurantId && tableId) {
        socket.join(`table:${restaurantId}:${tableId}`);
        socket.emit('joined:table', { restaurantId, tableId });
      }
    });

    socket.on('join:staff', ({ restaurantId, role, userId }) => {
      if (!restaurantId || !role) return;
      socket.join(`restaurant:${restaurantId}`);
      if (role === 'kitchen_staff') socket.join(`restaurant:${restaurantId}:kitchen`);
      if (role === 'waiter') {
        socket.join(`restaurant:${restaurantId}:waiter`);
        if (userId) socket.join(`restaurant:${restaurantId}:waiter:${userId}`);
      }
      if (role === 'receptionist') socket.join(`restaurant:${restaurantId}:receptionist`);
      if (role === 'restaurant_owner' || role === 'manager') {
        socket.join(`restaurant:${restaurantId}:owner`);
      }
    });

    socket.on('disconnect', () => {});
  });

  return ioInstance;
};

export const getIO = () => ioInstance;

export const emitToRoom = (room, event, payload) => {
  if (!ioInstance) return;
  ioInstance.to(room).emit(event, {
    ...payload,
    _emittedAt: new Date().toISOString(),
  });
};
