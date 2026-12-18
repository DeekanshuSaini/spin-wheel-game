const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

const DEFAULT_STATE = {
  segments: [
    { label: '50', probability: 1, locked: false },
    { label: '0', probability: 10, locked: false },
    { label: '5', probability: 13.5, locked: false },
    { label: '10', probability: 10, locked: false },
    { label: '5', probability: 13.5, locked: false },
    { label: '100', probability: 0, locked: false },
    { label: '20', probability: 5, locked: false },
    { label: '5', probability: 13.5, locked: false },
    { label: '0', probability: 10, locked: false },
    { label: '200', probability: 0, locked: false },
    { label: '0', probability: 10, locked: false },
    { label: '5', probability: 13.5, locked: false }
  ],
  nextSpinOverride: null,
  nextSpinOverrideId: null,
  settings: {
    title: 'Lucky Spin Wheel',
    subtitle: 'Enter your name and spin the wheel to reveal your number!',
    spinDurationSec: 5,
    removeWinnerAfterSpin: false,
    soundEnabled: true,
    allowDuplicates: true,
    autoBalanceProbabilities: true
  },
  history: [],
  updatedAt: Date.now()
};

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function round1(num) {
  return Math.round(num * 10) / 10;
}

function normalizeSegments(segments) {
  if (!Array.isArray(segments) || segments.length === 0) return [];
  const list = segments.map((s) => ({
    label: String(s.label !== undefined && s.label !== null ? s.label : '').trim(),
    probability: Math.max(0, Number(s.probability) || 0),
    locked: Boolean(s.locked)
  }));
  const total = list.reduce((sum, s) => sum + s.probability, 0);
  if (total <= 0) {
    const equal = round1(100 / list.length);
    list.forEach((s) => {
      s.probability = equal;
    });
  } else {
    list.forEach((s) => {
      s.probability = round1((s.probability / total) * 100);
    });
  }
  const sum = list.reduce((acc, s) => acc + s.probability, 0);
  const diff = round1(100 - sum);
  if (diff !== 0 && list.length > 0) {
    list[0].probability = round1(Math.max(0, list[0].probability + diff));
  }
  return list;
}

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return {
          ...clone(DEFAULT_STATE),
          ...parsed,
          settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
          history: Array.isArray(parsed.history) ? parsed.history.slice(0, 200) : []
        };
      }
    }
  } catch (err) {
    console.warn('Could not read saved state, using defaults:', err.message);
  }
  return clone(DEFAULT_STATE);
}

let appState = loadState();
const sseClients = new Set();

function persistState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(appState, null, 2), 'utf8');
  } catch (err) {
    console.warn('Could not persist state:', err.message);
  }
}

function broadcastState() {
  const payload = `data: ${JSON.stringify({ type: 'state', data: appState })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch (e) {
      sseClients.delete(res);
    }
  }
}

// Keep SSE connections alive behind proxies/mobile networks
const heartbeatTimer = setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': ping\n\n');
    } catch (e) {
      sseClients.delete(res);
    }
  }
}, 20000);
heartbeatTimer.unref();

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate'
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function handleApi(req, res, pathname) {
  if (pathname === '/api/state' && req.method === 'GET') {
    sendJson(res, 200, appState);
    return true;
  }

  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(`data: ${JSON.stringify({ type: 'state', data: appState })}\n\n`);
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
    return true;
  }

  if (pathname === '/api/state' && req.method === 'PATCH') {
    readJsonBody(req)
      .then((patch) => {
        if (!patch || typeof patch !== 'object') {
          sendJson(res, 400, { error: 'Invalid patch object' });
          return;
        }
        const next = { ...appState };
        if (Array.isArray(patch.segments)) next.segments = patch.segments;
        if ('nextSpinOverride' in patch) {
          next.nextSpinOverride =
            patch.nextSpinOverride !== null &&
            patch.nextSpinOverride !== undefined &&
            String(patch.nextSpinOverride).trim() !== ''
              ? String(patch.nextSpinOverride).trim()
              : null;
        }
        if ('nextSpinOverrideId' in patch) {
          next.nextSpinOverrideId =
            next.nextSpinOverride && patch.nextSpinOverrideId
              ? String(patch.nextSpinOverrideId).trim()
              : null;
        }
        if (patch.settings && typeof patch.settings === 'object') {
          next.settings = { ...next.settings, ...patch.settings };
        }
        if (Array.isArray(patch.history)) {
          next.history = patch.history.slice(0, 200);
        }
        next.updatedAt = Date.now();
        appState = next;
        persistState();
        broadcastState();
        sendJson(res, 200, appState);
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
    return true;
  }

  if (pathname === '/api/spin' && req.method === 'POST') {
    readJsonBody(req)
      .then((body) => {
        const entry = body && body.entry;
        if (!entry || typeof entry !== 'object') {
          sendJson(res, 400, { error: 'Missing spin entry' });
          return;
        }
        const cleanEntry = {
          id: String(entry.id || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`),
          playerName: String(entry.playerName || 'Player').trim(),
          number: String(entry.number),
          timestamp: Number(entry.timestamp) || Date.now()
        };
        const next = { ...appState };
        next.history = [cleanEntry, ...(next.history || [])].slice(0, 200);
        if (body.removeWinner && Array.isArray(next.segments)) {
          const idx = next.segments.findIndex((s) => String(s.label) === cleanEntry.number);
          if (idx !== -1) {
            next.segments = next.segments.slice();
            next.segments.splice(idx, 1);
            if (next.settings.autoBalanceProbabilities !== false && next.segments.length > 0) {
              next.segments = normalizeSegments(next.segments);
            }
          }
        }
        // Intentionally does NOT touch nextSpinOverride / nextSpinOverrideId
        next.updatedAt = Date.now();
        appState = next;
        persistState();
        broadcastState();
        sendJson(res, 200, appState);
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
    return true;
  }

  if (pathname === '/api/reset' && req.method === 'POST') {
    readJsonBody(req)
      .then((body) => {
        appState = {
          ...clone(DEFAULT_STATE),
          ...(body && typeof body === 'object' ? body : {}),
          updatedAt: Date.now()
        };
        persistState();
        broadcastState();
        sendJson(res, 200, appState);
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
    return true;
  }

  return false;
}

function resolveFilePath(urlPath) {
  const cleanPath = decodeURIComponent(urlPath.split('?')[0]);
  const normalized = path.posix.normalize(cleanPath);
  const target = normalized === '/' ? '/index.html' : normalized;

  const fullPath = path.join(PUBLIC_DIR, target);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    return null;
  }

  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    return fullPath;
  }

  // Mimic Firebase Hosting cleanUrls: true (/admin -> /admin.html)
  if (!path.extname(fullPath)) {
    const htmlPath = `${fullPath}.html`;
    if (fs.existsSync(htmlPath) && fs.statSync(htmlPath).isFile()) {
      return htmlPath;
    }
  }

  return null;
}

function getLocalNetworkIps() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    if (!handleApi(req, res, urlObj.pathname)) {
      sendJson(res, 404, { error: 'Not Found' });
    }
    return;
  }

  const filePath = resolveFilePath(urlObj.pathname);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 Internal Server Error');
      return;
    }

    let body = content;
    // Tell client JS that built-in Node server sync endpoints are active
    if (ext === '.html') {
      const html = content.toString('utf8');
      const flag = '<script>window.SERVER_SYNC_ENABLED = true;</script></head>';
      body = Buffer.from(html.replace('</head>', flag), 'utf8');
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store, no-cache, must-revalidate'
    });
    res.end(body);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Spin Wheel server running with real-time cross-device sync:`);
  console.log(`  Local Game Screen : http://localhost:${PORT}/`);
  console.log(`  Local Admin Panel : http://localhost:${PORT}/admin`);
  const ips = getLocalNetworkIps();
  for (const ip of ips) {
    console.log(`  Network Game      : http://${ip}:${PORT}/`);
    console.log(`  Network Admin     : http://${ip}:${PORT}/admin`);
  }
});