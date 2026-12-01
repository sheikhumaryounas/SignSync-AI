// Metro config: Expo defaults plus the sign-recognition server, started and proxied by Expo.
//
// The phone already reaches this laptop on Metro's port (8081) to load the app. Requests to
// /sign-api/* are forwarded to the Python server on this laptop (port 8000), so recognition works
// wherever the app itself loads, even on networks or firewalls that block port 8000.
//
// `npx expo start` also starts that Python server (server/.venv) and restarts it if it stops, so it
// never has to be started by hand. Set SIGNSYNC_AUTOSTART=0 to manage the server yourself.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { getDefaultConfig } = require('expo/metro-config');

const SIGN_API_PREFIX = '/sign-api';
const SIGN_API_PORT = Number(process.env.SIGN_API_PORT || 8000);
const SERVER_DIR = path.join(__dirname, 'server');
const VENV_PYTHON =
  process.platform === 'win32'
    ? path.join(SERVER_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(SERVER_DIR, '.venv', 'bin', 'python');
// Loading the model takes about 15 s; give a slow laptop much longer before calling it stuck.
const STARTUP_LIMIT_MS = 120000;
// A server that keeps crashing is not restarted forever: its log says why.
const MAX_RESTARTS = 5;
const RESTART_WINDOW_MS = 5 * 60 * 1000;

const config = getDefaultConfig(__dirname);

// One line per proxied request, to see whether the phone's requests arrive and what they got back.
const LOG_FILE = path.join(__dirname, '.expo', 'sign-api.log');
// Everything the Python server prints.
const SERVER_LOG_FILE = path.join(__dirname, '.expo', 'sign-server.log');
fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });

function log(line) {
  console.log(`[sign-api] ${line}`);
  fs.appendFile(LOG_FILE, `${new Date().toISOString()} ${line}\n`, () => {});
}

// Only `expo start` / `expo run:*` serve the app. Other commands (export, doctor) and Metro's
// transform workers also load this file and must not start a server.
const autoStart =
  process.env.SIGNSYNC_AUTOSTART !== '0' &&
  !process.env.JEST_WORKER_ID &&
  process.argv.some((a) => a === 'start' || a.startsWith('run:'));

function healthy(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: SIGN_API_PORT, path: '/health', timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

// One manager per process, even if Expo loads this config more than once.
const server =
  global.__signSyncServer ||
  (global.__signSyncServer = {
    state: 'off', // off | starting | ready | failed
    child: null,
    crashes: [],
    waiters: [],
    exiting: false,
  });

function setReady() {
  server.state = 'ready';
  server.waiters.splice(0).forEach((resolve) => resolve(true));
}

function canLaunch() {
  return autoStart && fs.existsSync(VENV_PYTHON);
}

function launch() {
  if (server.state === 'starting' || server.exiting) return;
  server.state = 'starting';
  const started = Date.now();
  log(`starting the sign-recognition server (port ${SIGN_API_PORT})...`);
  const out = fs.createWriteStream(SERVER_LOG_FILE, { flags: 'a' });
  out.write(`\n===== ${new Date().toISOString()} starting =====\n`);
  const child = spawn(
    VENV_PYTHON,
    ['-m', 'uvicorn', 'main:app', '--host', '0.0.0.0', '--port', String(SIGN_API_PORT)],
    { cwd: SERVER_DIR, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, PYTHONUNBUFFERED: '1' } }
  );
  server.child = child;
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });

  const poll = async () => {
    if (server.child !== child || server.state !== 'starting') return;
    if (await healthy()) {
      log(`sign-recognition server is ready (${Math.round((Date.now() - started) / 1000)} s)`);
      return setReady();
    }
    if (Date.now() - started > STARTUP_LIMIT_MS) {
      log(`sign-recognition server did not start within ${STARTUP_LIMIT_MS / 1000} s; see ${SERVER_LOG_FILE}`);
      return stopChild();
    }
    setTimeout(poll, 1000);
  };
  setTimeout(poll, 1000);

  child.on('error', (err) => log(`could not start the sign-recognition server: ${err.message}`));
  child.on('exit', (code) => {
    out.end(`===== exited with code ${code} =====\n`);
    if (server.child !== child) return;
    server.child = null;
    if (server.exiting) return;
    const now = Date.now();
    server.crashes = server.crashes.filter((t) => now - t < RESTART_WINDOW_MS).concat(now);
    if (server.crashes.length > MAX_RESTARTS) {
      server.state = 'failed';
      server.waiters.splice(0).forEach((resolve) => resolve(false));
      log(`sign-recognition server keeps stopping (code ${code}); not restarting. See ${SERVER_LOG_FILE}`);
      return;
    }
    server.state = 'off';
    log(`sign-recognition server stopped (code ${code}); restarting in 2 s`);
    setTimeout(launch, 2000);
  });
}

// On Windows the venv's python.exe is a launcher with the real Python as its child: kill the whole tree.
function stopChild() {
  const child = server.child;
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill();
}

if (autoStart && !global.__signSyncServerBooted) {
  global.__signSyncServerBooted = true;
  process.on('exit', () => {
    server.exiting = true;
    stopChild();
  });
  healthy().then((up) => {
    if (up) {
      log(`using the sign-recognition server already running on port ${SIGN_API_PORT}`);
      setReady();
    } else if (canLaunch()) {
      launch();
    } else {
      log(`server/.venv not found, so the sign-recognition server was not started. Set it up as in server/README.md.`);
    }
  });
}

/** Resolves true once the server answers, false if it fails or takes longer than timeoutMs. */
function waitForServer(timeoutMs) {
  if (server.state === 'ready') return Promise.resolve(true);
  if (server.state !== 'starting') return Promise.resolve(false);
  return new Promise((resolve) => {
    server.waiters.push(resolve);
    setTimeout(() => resolve(false), timeoutMs);
  });
}

function sendError(res, status, code, message) {
  if (res.headersSent) return res.end();
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: { code, message } }));
}

const sendStarting = (res) =>
  sendError(res, 503, 'server_starting', 'The sign-recognition server is starting on this computer.');

async function signApiProxy(req, res) {
  const started = Date.now();
  const who = `${req.socket.remoteAddress} ${req.method} ${req.url}`;
  const upstreamPath = req.url.slice(SIGN_API_PREFIX.length) || '/';
  res.on('finish', () => log(`${who} -> ${res.statusCode} in ${Date.now() - started} ms`));
  res.on('close', () => {
    if (!res.writableFinished) log(`${who} -> closed by the phone before the answer was sent`);
  });

  if (server.state === 'starting') {
    // A health check answers at once so the app can say "starting"; a recording waits for the server.
    if (upstreamPath.startsWith('/health')) return sendStarting(res);
    if (!(await waitForServer(60000))) return sendStarting(res);
  }

  const upstream = http.request(
    {
      host: '127.0.0.1',
      port: SIGN_API_PORT,
      method: req.method,
      path: upstreamPath,
      headers: { ...req.headers, host: `127.0.0.1:${SIGN_API_PORT}` },
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    }
  );
  upstream.on('error', (err) => {
    log(`${who} -> upstream error: ${err.message}`);
    // Not running (stopped, or closed by hand): start it again and tell the app to wait.
    if (err.code === 'ECONNREFUSED' && server.state !== 'failed' && canLaunch()) {
      launch();
      return sendStarting(res);
    }
    sendError(
      res,
      502,
      'server_down',
      `The sign-recognition server is not running on this computer (port ${SIGN_API_PORT}).`
    );
  });
  req.pipe(upstream);
}

const previous = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, metroServer) => {
  const next = previous ? previous(middleware, metroServer) : middleware;
  return (req, res, nextFn) => {
    if (req.url === SIGN_API_PREFIX || req.url.startsWith(`${SIGN_API_PREFIX}/`)) return signApiProxy(req, res);
    return next(req, res, nextFn);
  };
};

module.exports = config;
