import { homedir } from 'node:os';
import { join } from 'node:path';

export const PORT = parseInt(process.env.CODEX_PROXY_PORT || '4000', 10);
export const OPENAI_BASE_URL = 'https://api.openai.com';
export const CONFIG_DIR = join(homedir(), '.codex-proxy');
export const KEYS_FILE = join(CONFIG_DIR, 'keys.json');
export const ACCOUNTS_FILE = join(CONFIG_DIR, 'accounts.json');
export const CONFIG_FILE = join(CONFIG_DIR, 'config.json');
export const PID_FILE = join(CONFIG_DIR, 'proxy.pid');
export const MAX_RETRIES = 3;
export const DEFAULT_COOLDOWN_MS = 60_000;
export const DEFAULT_STRATEGY = 'round-robin';
export const BODY_LIMIT = '10mb';
