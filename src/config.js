import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { CONFIG_DIR, KEYS_FILE, ACCOUNTS_FILE, CONFIG_FILE, DEFAULT_STRATEGY } from './constants.js';

function ensureDir() {
  mkdirSync(CONFIG_DIR, { recursive: true });
}

export function loadKeys() {
  ensureDir();
  if (!existsSync(KEYS_FILE)) {
    writeFileSync(KEYS_FILE, '[]', 'utf-8');
    return [];
  }
  return JSON.parse(readFileSync(KEYS_FILE, 'utf-8'));
}

export function saveKeys(keys) {
  ensureDir();
  writeFileSync(KEYS_FILE, JSON.stringify(keys, null, 2), 'utf-8');
}

export function loadAccounts() {
  ensureDir();
  if (!existsSync(ACCOUNTS_FILE)) {
    writeFileSync(ACCOUNTS_FILE, '[]', 'utf-8');
    return [];
  }
  return JSON.parse(readFileSync(ACCOUNTS_FILE, 'utf-8'));
}

export function saveAccounts(accounts) {
  ensureDir();
  writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), 'utf-8');
}

export function loadConfig() {
  ensureDir();
  if (!existsSync(CONFIG_FILE)) {
    const defaults = { strategy: DEFAULT_STRATEGY };
    writeFileSync(CONFIG_FILE, JSON.stringify(defaults, null, 2), 'utf-8');
    return defaults;
  }
  return JSON.parse(readFileSync(CONFIG_FILE, 'utf-8'));
}

export function saveConfig(config) {
  ensureDir();
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
}
