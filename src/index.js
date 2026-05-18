import { PORT } from './constants.js';
import { createServer } from './server.js';
import { log } from './utils/logger.js';

const { app, accountManager, keyManager } = createServer();

app.listen(PORT, () => {
  const accStats = accountManager.getStats();
  const keyStats = keyManager.getStats();
  log.ok(`Codex Proxy running on http://localhost:${PORT}`);
  log.info(`Dashboard: http://localhost:${PORT}`);
  log.info(`Proxy endpoint: http://localhost:${PORT}/v1/`);
  log.info(`Accounts: ${accStats.totalAccounts} (${accStats.enabledAccounts} enabled)`);
  log.info(`API Keys: ${keyStats.totalKeys} (${keyStats.enabledKeys} enabled)`);
  log.info(`Mode: ${accStats.totalAccounts > 0 ? 'OAuth Accounts' : 'API Keys'}`);
  log.info(`Strategy: ${accStats.strategy}`);
});
