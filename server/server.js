'use strict';

/**
 * CivicPulse Enterprise static server.
 *
 * Zero runtime dependencies. Serves the ./client directory, exposes
 * GET /api/health, and refuses any request that could escape the client root.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');

const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.resolve(__dirname, '..', 'client');
const STARTED_AT = Date.now();

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
});

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' https: data:",
  "connect-src 'self' https://fakestoreapi.com",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
});

/**
 * Translate a raw request path into an absolute file path inside ROOT.
 * Returns { filePath } on success or { status } when the request is refused.
 */
function resolveSafePath(rawPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch (error) {
    return { status: 400 };
  }

  if (decoded.includes('\0')) {
    return { status: 400 };
  }

  const segments = decoded.split(/[\\/]+/).filter(Boolean);
  if (segments.some((segment) => segment === '..')) {
    return { status: 403 };
  }
  if (segments.some((segment) => segment.startsWith('.'))) {
    return { status: 403 };
  }

  const candidate = path.resolve(ROOT, path.join(...segments, ''));
  if (candidate !== ROOT && !candidate.startsWith(ROOT + path.sep)) {
    return { status: 403 };
  }
  return { filePath: candidate };
}

function sendText(res, status, message, extraHeaders = {}) {
  const body = `${message}\n`;
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function sendJson(res, status, payload, headOnly) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(headOnly ? undefined : body);
}

function serveFile(res, filePath, stats, headOnly) {
  const extension = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[extension] || 'application/octet-stream';
  const cacheControl = extension === '.html' ? 'no-cache' : 'public, max-age=3600';

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Length': stats.size,
    'Cache-Control': cacheControl
  });

  if (headOnly) {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      sendText(res, 500, 'Internal Server Error');
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

function handleRequest(req, res) {
  const method = req.method || 'GET';
  const headOnly = method === 'HEAD';

  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }

  const rawUrl = req.url || '/';
  if (!rawUrl.startsWith('/')) {
    sendText(res, 400, 'Bad Request');
    return;
  }

  const rawPath = rawUrl.split('?')[0].split('#')[0];

  if (rawPath === '/api/health') {
    sendJson(
      res,
      200,
      {
        status: 'ok',
        service: pkg.name,
        version: pkg.version,
        uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
        timestamp: new Date().toISOString()
      },
      headOnly
    );
    return;
  }

  const resolved = resolveSafePath(rawPath);
  if (resolved.status) {
    sendText(res, resolved.status, resolved.status === 403 ? 'Forbidden' : 'Bad Request');
    return;
  }

  fs.stat(resolved.filePath, (statError, stats) => {
    if (statError) {
      sendText(res, 404, 'Not Found');
      return;
    }

    if (stats.isDirectory()) {
      const indexPath = path.join(resolved.filePath, 'index.html');
      fs.stat(indexPath, (indexError, indexStats) => {
        if (indexError || !indexStats.isFile()) {
          sendText(res, 404, 'Not Found');
          return;
        }
        serveFile(res, indexPath, indexStats, headOnly);
      });
      return;
    }

    if (!stats.isFile()) {
      sendText(res, 404, 'Not Found');
      return;
    }

    serveFile(res, resolved.filePath, stats, headOnly);
  });
}

function createAppServer() {
  return http.createServer((req, res) => {
    try {
      handleRequest(req, res);
    } catch (error) {
      if (!res.headersSent) {
        sendText(res, 500, 'Internal Server Error');
      } else {
        res.destroy();
      }
    }
  });
}

function start() {
  const server = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`CivicPulse Enterprise running at http://${HOST}:${PORT}`);
    console.log(`Health check: http://${HOST}:${PORT}/api/health`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received. Closing server.`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

if (require.main === module) {
  start();
}

module.exports = { createAppServer, resolveSafePath, ROOT };
