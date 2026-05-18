const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function ts() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export const log = {
  info: (msg, ...args) => console.log(`${COLORS.dim}${ts()}${COLORS.reset} ${COLORS.cyan}INFO${COLORS.reset}  ${msg}`, ...args),
  warn: (msg, ...args) => console.log(`${COLORS.dim}${ts()}${COLORS.reset} ${COLORS.yellow}WARN${COLORS.reset}  ${msg}`, ...args),
  error: (msg, ...args) => console.log(`${COLORS.dim}${ts()}${COLORS.reset} ${COLORS.red}ERROR${COLORS.reset} ${msg}`, ...args),
  ok: (msg, ...args) => console.log(`${COLORS.dim}${ts()}${COLORS.reset} ${COLORS.green}OK${COLORS.reset}    ${msg}`, ...args),
  req: (method, path, status) => {
    const color = status < 300 ? COLORS.green : status < 400 ? COLORS.yellow : COLORS.red;
    console.log(`${COLORS.dim}${ts()}${COLORS.reset} ${COLORS.blue}REQ${COLORS.reset}   ${method} ${path} ${color}${status}${COLORS.reset}`);
  },
};
