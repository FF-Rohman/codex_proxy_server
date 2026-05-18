import { Router } from 'express';

export function createDashboardRoutes(accountManager, keyManager, requestLog) {
  const router = Router();

  // ── Accounts ──
  router.get('/accounts', (_req, res) => {
    res.json(accountManager.getStatus());
  });

  router.post('/accounts/import', (_req, res) => {
    try {
      const account = accountManager.importFromCodex();
      res.status(201).json({ id: account.id, email: account.email, planType: account.planType });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/accounts/:id', (req, res) => {
    try {
      accountManager.removeAccount(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  router.patch('/accounts/:id/toggle', (req, res) => {
    try {
      const acc = accountManager.toggleAccount(req.params.id);
      res.json({ id: acc.id, enabled: acc.enabled });
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  router.post('/accounts/:id/refresh', async (req, res) => {
    const ok = await accountManager.refreshToken(req.params.id);
    res.json({ ok });
  });

  router.get('/accounts/stats', (_req, res) => {
    res.json(accountManager.getStats());
  });

  // ── API Keys (still supported as fallback) ──
  router.get('/keys', (_req, res) => {
    res.json(keyManager.getStatus());
  });

  router.post('/keys', (req, res) => {
    const { key, name } = req.body;
    if (!key || typeof key !== 'string') {
      return res.status(400).json({ error: 'Missing or invalid "key" field' });
    }
    try {
      const entry = keyManager.addKey(key.trim(), name?.trim());
      res.status(201).json({ id: entry.id, name: entry.name, keyPreview: maskKey(entry.key) });
    } catch (err) {
      res.status(409).json({ error: err.message });
    }
  });

  router.delete('/keys/:id', (req, res) => {
    try {
      keyManager.removeKey(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  router.patch('/keys/:id/toggle', (req, res) => {
    try {
      const key = keyManager.toggleKey(req.params.id);
      res.json({ id: key.id, enabled: key.enabled });
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  // ── Stats ──
  router.get('/stats', (_req, res) => {
    res.json({
      ...accountManager.getStats(),
      ...keyManager.getStats(),
      mode: accountManager.getAvailableAccounts().length > 0 ? 'oauth' : 'apikey',
    });
  });

  // ── Strategy ──
  router.put('/strategy', (req, res) => {
    const { strategy } = req.body;
    try {
      accountManager.setStrategy(strategy);
      keyManager.setStrategy(strategy);
      res.json({ strategy });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // ── Logs ──
  router.get('/logs', (req, res) => {
    const limit = parseInt(req.query.limit) || 100;
    res.json(requestLog.getRecent(limit));
  });

  router.delete('/logs', (_req, res) => {
    requestLog.clear();
    res.json({ ok: true });
  });

  // ── Settings ──
  router.get('/settings', (_req, res) => {
    res.json({
      strategy: accountManager.strategy,
      strategies: ['round-robin', 'least-used', 'failover-priority'],
      mode: accountManager.getAvailableAccounts().length > 0 ? 'oauth' : 'apikey',
    });
  });

  return router;
}

function maskKey(key) {
  if (!key || key.length < 8) return '***';
  return key.slice(0, 5) + '...' + key.slice(-4);
}
