import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { QuoteError, clientIp, handleQuote } from './lib/quoteHandler.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/favicon.ico': ['favicon.svg', 'image/svg+xml'],
  '/fonts/fraunces.woff2': ['fonts/fraunces.woff2', 'font/woff2'],
  '/fonts/fraunces-italic.woff2': ['fonts/fraunces-italic.woff2', 'font/woff2'],
  '/fonts/outfit.woff2': ['fonts/outfit.woff2', 'font/woff2'],
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

export function loadEnvFile(file = path.join(ROOT, '.env')) {
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const succeed = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 32_000) {
        fail(new QuoteError('Request is too large.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        fail(new QuoteError('Request body must be a JSON object.', 400));
        return;
      }
      try {
        succeed(JSON.parse(raw));
      } catch {
        fail(new QuoteError('Request body must be JSON.', 400));
      }
    });
    req.on('error', () => fail(new QuoteError('Could not read the request.', 400)));
  });
}

function staticTarget(pathname) {
  if (pathname === '/lib/fare.js') {
    return { file: path.join(ROOT, 'lib', 'fare.js'), type: 'text/javascript; charset=utf-8' };
  }
  const entry = STATIC_FILES[pathname];
  if (!entry) return null;
  return { file: path.join(ROOT, entry[0]), type: entry[1] };
}

export async function handleRequest(req, res) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  try {
    if (url.pathname === '/api/quote') {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
      }
      const body = await readBody(req);
      const result = await handleQuote(body, { ip: clientIp(req) });
      sendJson(res, 200, result);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    const target = staticTarget(url.pathname);
    if (!target) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    const data = await readFile(target.file);
    const cache = target.type.startsWith('font/') ? 'public, max-age=86400' : 'no-cache';
    res.writeHead(200, {
      'Content-Type': target.type,
      'Content-Length': data.length,
      'Cache-Control': cache,
      ...SECURITY_HEADERS,
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (error) {
    const status = error instanceof QuoteError ? error.status : 500;
    const message = error instanceof QuoteError ? error.message : 'Something went wrong.';
    if (!(error instanceof QuoteError) || status >= 500) console.error(error);
    if (!res.headersSent) sendJson(res, status, { error: message });
    else res.end();
  }
}

export function startServer({ port = 3000, host = '127.0.0.1' } = {}) {
  const server = createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      console.error(error);
      if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong.' });
    });
  });
  return new Promise((resolve) => {
    server.listen(port, host, () => resolve(server));
  });
}

function resolvePort(value) {
  if (!value) return 3000;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535.');
  }
  return port;
}

const entry = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (entry === import.meta.url) {
  loadEnvFile();
  const port = resolvePort(process.env.PORT);
  const host = process.env.HOST || '127.0.0.1';
  startServer({ port, host }).then((server) => {
    const actual = server.address().port;
    console.log(`Shoreline fare quote running at http://${host}:${actual}`);
  }).catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
