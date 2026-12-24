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
const argv = new Set(process.argv.slice(2));
const forceHost = argv.has('--host');
const forceDocker = argv.has('--docker');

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
function existsFile(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
function findCli() {
  const candidates = [
    process.env.DSH_CLI,
    'C:/nvm4w/nodejs/node_modules/@deepseek-ai/dsh/lib/bin.js',
    path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    path.join(process.env.LOCALAPPDATA || '', 'nvm', 'v22.22.3', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
  ].filter(Boolean);
  return candidates.find(existsFile) || '';
}

function tokenFromText(text, port) {
  const m = String(text || '').match(TOKEN_RE);
  return m && Number(m[1]) === port ? m[2] : '';
}
function waitForToken(port, readLog, getExit, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const token = tokenFromText(readLog(), port);
      if (token) { clearInterval(timer); resolve(token); return; }
      if (getExit() !== null) { clearInterval(timer); reject(new Error('DSH exited before printing a token')); return; }
      if (Date.now() - start > timeoutMs) { clearInterval(timer); reject(new Error('Timed out waiting for DSH token')); }
    }, 800);
  });
}

async function startDocker(dshPort) {
  console.log('[cloud-web] Docker daemon available: building/starting one minimal container');
  const env = { ...process.env, DSH_PORT: String(dshPort) };
  const up = spawnSync('docker', ['compose', '-f', path.join(cloudRoot, 'compose.yml'), 'up', '-d', '--build'], { cwd: cloudRoot, env, stdio: 'inherit' });
  if (up.status !== 0) throw new Error('docker compose up failed');
  let logs = '';
  const token = await waitForToken(
    dshPort,
    () => {
      const r = spawnSync('docker', ['logs', 'wb-cloud-dsh'], { encoding: 'utf8' });
      logs = String(r.stdout || '') + String(r.stderr || '');
      return logs;
    },
    () => null,
  );
  return { token, cleanup: () => spawnSync('docker', ['compose', '-f', path.join(cloudRoot, 'compose.yml'), 'down'], { cwd: cloudRoot, stdio: 'ignore' }) };
}

async function startHost(dshPort) {
  copyProfile();
  const cli = findCli();
  if (!cli) throw new Error('DSH CLI not found. Set DSH_CLI or start Docker Desktop.');
  console.log('[cloud-web] host trial with isolated DSH_HOME (desktop engine untouched)');
  const env = { ...process.env, DSH_HOME: dataHome, DSH_PORT: String(dshPort), MAGPIE_GATEWAY_KEY: process.env.MAGPIE_GATEWAY_KEY || 'magpie' };
  const child = spawn(process.execPath, [cli, '--profile', 'web', '--host', '127.0.0.1', '--port', String(dshPort), '--no-open'], {
    cwd: profileDir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (c) => { output += String(c); });
  child.stderr.on('data', (c) => { output += String(c); });
  const token = await waitForToken(dshPort, () => output, () => child.exitCode);
  return { token, cleanup: () => { try { child.kill(); } catch {} } };
}

const dshPort = await freePort(Number(process.env.DSH_PORT || 3093), [DESKTOP_PORT]);
const webPort = await freePort(Number(process.env.WEB_PORT || 8088), [DESKTOP_PORT, dshPort]);
console.log(`[cloud-web] selected DSH_PORT=${dshPort} WEB_PORT=${webPort} (desktop ${DESKTOP_PORT} untouched)`);

let started = null;
if (!forceHost && dockerReady()) {
  try {
    started = await startDocker(dshPort);
  } catch (e) {
    console.log('[cloud-web] Docker trial failed, falling back to host: ' + e.message);
    spawnSync('docker', ['compose', '-f', path.join(cloudRoot, 'compose.yml'), 'down'], { cwd: cloudRoot, stdio: 'ignore' });
  }
} else if (forceDocker && !dockerReady()) {
  console.log('[cloud-web] --docker requested but daemon is not running; falling back to host');
}
if (!started) started = await startHost(dshPort);

console.log(`[cloud-web] DSH token captured on port ${dshPort}`);
const shell = spawn(process.execPath, [shellServer], {
  cwd: cloudRoot,
  env: { ...process.env, DSH_PORT: String(dshPort), WEB_PORT: String(webPort), DSH_TOKEN: started.token },
  stdio: 'inherit',
});
console.log(`[cloud-web] open http://127.0.0.1:${webPort}/`);

function cleanup() {
  try { shell.kill(); } catch {}
  try { started.cleanup(); } catch {}
  process.exit(0);
}
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
