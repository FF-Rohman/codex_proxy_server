#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PID_FILE, PORT, CONFIG_DIR } from '../src/constants.js';
import { loadKeys, saveKeys } from '../src/config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const command = process.argv[2];

const commands = {
  start,
  stop,
  status,
  restart,
  'add-key': addKey,
  'list-keys': listKeys,
  help: showHelp,
};

const fn = commands[command];
if (!fn) {
  if (command) console.error(`Unknown command: ${command}\n`);
  showHelp();
  process.exit(command ? 1 : 0);
}

fn();

function start() {
  if (isRunning()) {
    console.log(`Proxy is already running (PID ${readPid()})`);
    return;
  }

  const child = spawn('node', [join(ROOT, 'src', 'index.js')], {
    detached: true,
    stdio: 'ignore',
    cwd: ROOT,
  });

  child.unref();
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(PID_FILE, String(child.pid));
  console.log(`Codex Proxy started (PID ${child.pid})`);
  console.log(`  Dashboard: http://localhost:${PORT}/dashboard`);
  console.log(`  Proxy:     http://localhost:${PORT}/v1/`);
}

function stop() {
  const pid = readPid();
  if (!pid || !isRunning()) {
    console.log('Proxy is not running');
    cleanup();
    return;
  }
  try {
    process.kill(pid, 'SIGTERM');
    console.log(`Proxy stopped (PID ${pid})`);
  } catch {
    console.log('Proxy process not found');
  }
  cleanup();
}

function restart() {
  stop();
  setTimeout(start, 500);
}

function status() {
  const pid = readPid();
  if (pid && isRunning()) {
    console.log(`Proxy is running (PID ${pid})`);
    console.log(`  Dashboard: http://localhost:${PORT}/dashboard`);
    console.log(`  Health:    http://localhost:${PORT}/health`);
  } else {
    console.log('Proxy is not running');
  }

  const keys = loadKeys();
  console.log(`\nKeys: ${keys.length}`);
  for (const k of keys) {
    const preview = k.key.slice(0, 5) + '...' + k.key.slice(-4);
    const state = k.enabled ? 'enabled' : 'disabled';
    console.log(`  ${k.name} (${preview}) - ${state} - ${k.stats.requests} requests`);
  }
}

function addKey() {
  const key = process.argv[3];
  const name = process.argv[4] || '';
  if (!key) {
    console.error('Usage: codex-proxy add-key <api-key> [name]');
    process.exit(1);
  }
  const keys = loadKeys();
  if (keys.some(k => k.key === key)) {
    console.error('Key already exists');
    process.exit(1);
  }
  keys.push({
    id: randomUUID(),
    key,
    name: name || `key-${keys.length + 1}`,
    enabled: true,
    addedAt: new Date().toISOString(),
    stats: { requests: 0, errors: 0, lastUsed: null },
  });
  saveKeys(keys);
  console.log(`Key added: ${name || `key-${keys.length}`}`);
}

function listKeys() {
  const keys = loadKeys();
  if (keys.length === 0) {
    console.log('No keys configured. Add one: codex-proxy add-key <api-key>');
    return;
  }
  console.log(`\n${'Name'.padEnd(20)} ${'Key'.padEnd(18)} ${'Status'.padEnd(10)} ${'Requests'.padEnd(10)}`);
  console.log('-'.repeat(60));
  for (const k of keys) {
    const preview = k.key.slice(0, 5) + '...' + k.key.slice(-4);
    const state = k.enabled ? 'enabled' : 'disabled';
    console.log(`${k.name.padEnd(20)} ${preview.padEnd(18)} ${state.padEnd(10)} ${String(k.stats.requests).padEnd(10)}`);
  }
}

function showHelp() {
  console.log(`
Codex Proxy - OpenAI API Key Rotation Manager

Usage: codex-proxy <command>

Commands:
  start              Start the proxy server (background)
  stop               Stop the proxy server
  restart            Restart the proxy server
  status             Show proxy status and key info
  add-key <key>      Add an OpenAI API key
  list-keys          List all configured keys
  help               Show this help

Environment:
  CODEX_PROXY_PORT   Port to listen on (default: 4000)
`);
}

function readPid() {
  if (!existsSync(PID_FILE)) return null;
  return parseInt(readFileSync(PID_FILE, 'utf-8').trim(), 10);
}

function isRunning() {
  const pid = readPid();
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function cleanup() {
  if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
}
