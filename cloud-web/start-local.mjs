import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cloudRoot = path.dirname(fileURLToPath(import.meta.url));
const dataHome = path.join(cloudRoot, 'data', 'home');
const profileDir = path.join(dataHome, 'profiles', 'web');
const shellServer = path.join(cloudRoot, 'web-shell', 'server.mjs');
const DESKTOP_PORT = 3083;
const TOKEN_RE = /http:\/\/127\.0\.0\.1:(\d+)\/\?token=(\S+)/;

function listen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port });
    s.setTimeout(500);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}
async function freePort(start, avoid = []) {
  for (let p = start; p < start + 80; p++) {
    if (avoid.includes(p)) continue;
    if (!(await listen(p))) return p;
  }
  throw new Error('No free loopback port found from ' + start);
}
function dockerReady() {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore' });
  return r.status === 0;
}
function copyProfile() {
  fs.mkdirSync(profileDir, { recursive: true });
  for (const f of fs.readdirSync(path.join(cloudRoot, 'dsh-profile'))) {
    fs.copyFileSync(path.join(cloudRoot, 'dsh-profile', f), path.join(profileDir, f));
  }
}
function findCli() {
  const candidates = [
    process.env.DSH_CLI,
    'C:/nvm4w/nodejs/node_modules/@deepseek-ai/dsh/lib/bin.js',
    path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    path.join(process.env.LOCALAPPDATA || '', 'nvm', 'v22.22.3', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
  ].filter(Boolean);
  return candidates.find(existsSafe) || '';
}
function existsSafe(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }

const dshPort = await freePort(Number(process.env.DSH_PORT || 3093), [DESKTOP_PORT]);
const webPort = await freePort(Number(process.env.WEB_PORT || 8088), [DESKTOP_PORT, dshPort]);
console.log(`[cloud-web] selected DSH_PORT=${dshPort} WEB_PORT=${webPort} (desktop ${DESKTOP_PORT} untouched)`);

let tokenPromise;
let dshChild = null;
let composeUp = false;

if (dockerReady()) {
  console.log('[cloud-web] Docker daemon available: starting single minimal container');
  const env = { ...process.env, DSH_PORT: String(dshPort) };
  const up = spawnSync('docker', ['compose', '-f', path.join(cloudRoot, 'compose.yml'), 'up', '-d', '--build'], { cwd: cloudRoot, env, stdio: 'inherit' });
  if (up.status !== 0) throw new Error('docker compose up failed');
  composeUp = true;
  tokenPromise = new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const logs = spawnSync('docker', ['logs', 'wb-cloud-dsh'], { encoding: 'utf8' });
      const m = String(logs.stdout || '') .match(TOKEN_RE);
      if (m && Number(m[1]) === dshPort) { clearInterval(timer); resolve(m[2]); }
      else if (Date.now() - start > 180000) { clearInterval(timer); reject(new Error('Timed out waiting for DSH token from container')); }
    }, 1000);
  });
} else {
  console.log('[cloud-web] Docker daemon not running: host trial with isolated DSH_HOME (no desktop engine touched)');
  copyProfile();
  const cli = findCli();
  if (!cli) throw new Error('DSH CLI not found. Set DSH_CLI or start Docker Desktop.');
  const env = { ...process.env, DSH_HOME: dataHome, DSH_PORT: String(dshPort), MAGPIE_GATEWAY_KEY: process.env.MAGPIE_GATEWAY_KEY || 'magpie' };
  dshChild = spawn(process.execPath, [cli, '--profile', 'web', '--host', '127.0.0.1', '--port', String(dshPort), '--no-open'], {
    cwd: profileDir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let resolveToken;
  tokenPromise = new Promise((resolve, reject) => {
    resolveToken = resolve;
    const start = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - start > 180000) { clearInterval(timer); reject(new Error('Timed out waiting for DSH token')); }
    }, 1000);
    const onLine = (line) => {
      const m = String(line).match(TOKEN_RE);
      if (m && Number(m[1]) === dshPort) { clearInterval(timer); resolveToken(m[2]); }
    };
    dshChild.stdout.on('data', c => String(c).split(/\r?\n/).filter(Boolean).forEach(onLine));
    dshChild.stderr.on('data', c => String(c).split(/\r?\n/).filter(Boolean).forEach(onLine));
    dshChild.on('exit', code => { clearInterval(timer); reject(new Error('Isolated DSH exited: ' + code)); });
  });
}

const token = await tokenPromise;
console.log(`[cloud-web] DSH token captured on port ${dshPort}`);
const shell = spawn(process.execPath, [shellServer], {
  cwd: cloudRoot,
  env: { ...process.env, DSH_PORT: String(dshPort), WEB_PORT: String(webPort), DSH_TOKEN: token },
  stdio: 'inherit',
});
console.log(`[cloud-web] open http://127.0.0.1:${webPort}/`);

function cleanup() {
  try { shell.kill(); } catch {}
  if (dshChild) { try { dshChild.kill(); } catch {} }
  if (composeUp) spawnSync('docker', ['compose', '-f', path.join(cloudRoot, 'compose.yml'), 'down'], { cwd: cloudRoot, stdio: 'ignore' });
  process.exit(0);
}
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
