import express from 'express';
import cors from 'cors';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BODY_LIMIT } from './constants.js';
import { KeyManager } from './key-manager/index.js';
import { AccountManager } from './account-manager/index.js';
import { createProxyHandler } from './proxy/handler.js';
import { createDashboardRoutes } from './dashboard/routes.js';
import { createAuthRoutes } from './auth/oauth.js';
import { RequestLog } from './utils/request-log.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export function createServer() {
  const app = express();
  const keyManager = new KeyManager();
  const accountManager = new AccountManager();
  const requestLog = new RequestLog(500);
  const proxyHandler = createProxyHandler(accountManager, keyManager, requestLog);

  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: BODY_LIMIT }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      accounts: accountManager.getStats(),
      keys: keyManager.getStats(),
    });
  });

  app.use('/api', createDashboardRoutes(accountManager, keyManager, requestLog));
  app.use('/auth', createAuthRoutes(accountManager));

  app.all('/v1/*', proxyHandler);

  app.use(express.static(join(__dirname, 'dashboard', 'public')));

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/v1/') || req.path.startsWith('/api/') || req.path.startsWith('/auth/')) return next();
    res.sendFile(join(__dirname, 'dashboard', 'public', 'index.html'));
  });

  return { app, accountManager, keyManager };
}
