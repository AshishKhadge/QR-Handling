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
const isServerless = Boolean(
  process.env.VERCEL || process.env.NOW_REGION || process.env.AWS_LAMBDA_FUNCTION_NAME
);
app.set('trust proxy', 1);

let initPromise = null;
const ensureInitialized = async () => {
  if (mongoose.connection.readyState === 1 && globalThis._tableflowSeeded) {
    return;
  }
  if (!initPromise) {
    initPromise = (async () => {
      await connectDB();
      if (!isServerless) {
        initSocket(server);
      }
      await runFullSeed({ force: false });
      globalThis._tableflowSeeded = true;
      if (!isServerless) {
        await initEscalationEngine();
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
};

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

// Browser favicon guard (prevents 404/500 logs when opening backend URL directly)
app.get('/favicon.ico', (req, res) => res.status(204).end());

// Health check
app.get('/api/health', async (req, res, next) => {
  try {
    await ensureInitialized();
    res.json({
      success: true,
      service: 'TABLEFLOW API',
      environment: process.env.NODE_ENV || 'development',
      serverless: isServerless,
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// Ensure database is ready on every serverless / API invocation
app.use('/api', async (req, res, next) => {
  try {
    await ensureInitialized();
    next();
  } catch (err) {
    next(err);
  }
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
} else {
  // Backend-only deployment root status (e.g., server deployed standalone on Vercel/Render)
  app.get('/', (req, res) => {
    res.json({
      success: true,
      service: 'TABLEFLOW Backend API',
      health: '/api/health',
      status: 'running',
    });
  });
}

app.use(notFound);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 5005;

if (!isServerless) {
  ensureInitialized()
    .then(() => {
      server.listen(PORT, '0.0.0.0', () => {
        console.log(`TABLEFLOW server running on port ${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to boot TABLEFLOW server:', err);
      process.exit(1);
    });
}

export default app;
export { app, server };
