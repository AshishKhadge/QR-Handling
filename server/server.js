import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

import { connectDB } from './config/db.js';
import { buildCorsOptions } from './config/corsOptions.js';
import { uploadsDir } from './config/cloudinary.js';
import { initSocket } from './sockets/index.js';
import { initEscalationEngine } from './services/escalationService.js';
import { runFullSeed } from './services/seedService.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

import authRoutes from './routes/authRoutes.js';
import publicRoutes from './routes/publicRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import serviceRequestRoutes from './routes/serviceRequestRoutes.js';
import restaurantRoutes from './routes/restaurantRoutes.js';
import superAdminRoutes from './routes/superAdminRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
app.set('trust proxy', 1);

// Security & Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
);
app.use(cors(buildCorsOptions()));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Local uploads static serving
app.use('/uploads', express.static(uploadsDir));

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    service: 'TABLEFLOW API',
    environment: process.env.NODE_ENV || 'development',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/service-requests', serviceRequestRoutes);
app.use('/api/restaurant', restaurantRoutes);
// Public QR Redirect fallback (handles /qr/:token scanned URLs directly)
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/notifications', notificationRoutes);

// Serve built React SPA in production / unified single-host deployments
const clientDistDir = path.resolve(__dirname, '../client/dist');
const clientIndexHtml = path.join(clientDistDir, 'index.html');
if (fs.existsSync(clientIndexHtml)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/api') ||
      req.path.startsWith('/uploads') ||
      req.path.startsWith('/socket.io')
    ) {
      return next();
    }
    return res.sendFile(clientIndexHtml);
  });
}

app.use(notFound);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 5005;

const startServer = async () => {
  await connectDB();
  initSocket(server);
  await runFullSeed({ force: false });
  await initEscalationEngine();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TABLEFLOW server running on port ${PORT}`);
  });
};

startServer().catch((err) => {
  console.error('Failed to boot TABLEFLOW server:', err);
  process.exit(1);
});

export { app, server };
