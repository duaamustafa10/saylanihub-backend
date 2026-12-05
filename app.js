
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { Server as SocketIOServer } from 'socket.io';

import {
  connectDB,
  ensureDbConnected,
  getDbStatus,
  hasConfiguredMongoUri,
  isMongoConnected,
} from './config/db.js';

import {
  errorHandler,
  notFoundHandler,
} from './middlewares/errorHandler.js';

import Conversation from './model/Conversation.js';

import authRoutes from './routes/authRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import complaintRoutes from './routes/complaintRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import eventRoutes from './routes/eventRoutes.js';
import lostFoundRoutes from './routes/lostFoundRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import volunteerRoutes from './routes/volunteerRoutes.js';

import {
  addOnlineUser,
  emitToConversation,
  getOnlineUserIds,
  removeOnlineUser,
  setSocketIO,
} from './utils/socketEmitter.js';

import { verifyAccessToken } from './utils/token.js';

// Allowed frontend URLs
const getAllowedOrigins = () => {
  const list = [
    'http://localhost:3000',
    'http://localhost:5173',
  ];

  const configuredUrls = [
    process.env.CLIENT_URL,
    process.env.APP_URL,
  ].filter(Boolean);

  configuredUrls.forEach((urls) => {
    urls.split(',').forEach((url) => {
      const clean = url.trim().replace(/\/+$/, '');
      if (clean) list.push(clean);
    });
  });

  return [...new Set(list)];
};

// Create Express application
export const createExpressApp = () => {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  // CORS configuration
  const allowedOrigins = getAllowedOrigins();

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);

        const cleanOrigin = origin.replace(/\/+$/, '');

        if (allowedOrigins.includes(cleanOrigin)) {
          return callback(null, true);
        }

        return callback(new Error(`CORS blocked: ${origin}`));
      },
      credentials: true,
      methods: [
        'GET',
        'POST',
        'PUT',
        'PATCH',
        'DELETE',
        'OPTIONS',
      ],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With',
      ],
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Local uploads use backend/uploads.
  // Vercel temporary uploads use /tmp/uploads.
  const uploadsDir = process.env.VERCEL
    ? path.join('/tmp', 'uploads')
    : path.resolve(process.cwd(), 'uploads');

  fs.mkdirSync(uploadsDir, { recursive: true });

  app.use(
    '/uploads',
    (req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      next();
    },
    express.static(uploadsDir)
  );

  // Health check
  app.get('/api/health', async (_req, res) => {
    try {
      if (hasConfiguredMongoUri() && !isMongoConnected()) {
        await connectDB({ force: true });
      }

      return res.json({
        status: 'ok',
        service: 'saylanihub-api',
        database: getDbStatus(),
      });
    } catch (error) {
      return res.status(500).json({
        status: 'error',
        service: 'saylanihub-api',
        message: error.message,
        database: getDbStatus(),
      });
    }
  });

  // Ensure database connection for API requests
  app.use('/api', async (_req, _res, next) => {
    try {
      if (hasConfiguredMongoUri() && !isMongoConnected()) {
        await ensureDbConnected();
      }

      next();
    } catch (error) {
      next(error);
    }
  });

  // API routes
  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/api/lost-found', lostFoundRoutes);
  app.use('/api/complaints', complaintRoutes);
  app.use('/api/volunteers', volunteerRoutes);
  app.use('/api/events', eventRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/dashboard', dashboardRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

// Socket.IO configuration for local/server deployments
export const attachSocketIO = (httpServer) => {
  const allowedOrigins = getAllowedOrigins();

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);

        const cleanOrigin = origin.replace(/\/+$/, '');

        if (allowedOrigins.includes(cleanOrigin)) {
          return callback(null, true);
        }

        return callback(new Error(`CORS blocked: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
  });

  setSocketIO(io);

  io.use((socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization || '')
          .replace(/^Bearer\s+/i, '');

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = verifyAccessToken(token);

      socket.userId = String(decoded.sub);
      socket.userRole = decoded.role;

      next();
    } catch {
      next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.userId;

    socket.join(`user:${userId}`);
    addOnlineUser(userId, socket.id);

    socket.emit('presence:update', {
      onlineUserIds: getOnlineUserIds(),
    });

    socket.on('chat:join', async (conversationId) => {
      if (!conversationId) return;

      try {
        const conv = await Conversation.findById(conversationId).lean();

        if (
          conv &&
          (conv.participants || []).some(
            (p) => String(p) === userId
          )
        ) {
          socket.join(`conv:${String(conversationId)}`);
        }
      } catch {
        // Ignore invalid conversation IDs
      }
    });

    socket.on('chat:leave', (conversationId) => {
      if (conversationId) {
        socket.leave(`conv:${String(conversationId)}`);
      }
    });

    socket.on('chat:typing', ({ conversationId, isTyping }) => {
      if (!conversationId) return;

      socket.to(`conv:${String(conversationId)}`).emit('chat:typing', {
        conversationId: String(conversationId),
        userId,
        isTyping: Boolean(isTyping),
      });
    });

    socket.on('disconnect', () => {
      removeOnlineUser(userId, socket.id);
    });
  });

  return io;
};

// Vercel requires the Express application as the default export.
const app = createExpressApp();

export default app;
