/**
 * Zero-dependency static HTTP server for the DiscussingRoom dual-graph visualizer.
 * Serves `public/` at `/` and `src/` at `/src/` with path-traversal protection.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const SRC_DIR = path.join(PROJECT_ROOT, 'src');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

function resolveSafePath(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  if (clean === '/' || clean === '/index.html') {
    return { fullPath: path.join(PUBLIC_DIR, 'index.html'), root: PUBLIC_DIR };
  }
  if (clean.startsWith('/src/')) {
    const rel = clean.slice('/src/'.length);
    const full = path.resolve(SRC_DIR, rel);
    if (full.startsWith(SRC_DIR + path.sep)) {
      return { fullPath: full, root: SRC_DIR };
    }
    return null;
  }
  const rel = clean.replace(/^\/+/, '');
  const full = path.resolve(PUBLIC_DIR, rel);
  if (full.startsWith(PUBLIC_DIR + path.sep)) {
    return { fullPath: full, root: PUBLIC_DIR };
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let resolved;
  try {
    resolved = resolveSafePath(req.url || '/');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (!resolved) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved.fullPath);
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(resolved.fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fs.readFile(resolved.fullPath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
    } else {
      res.end(data);
    }
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
});

const port = Number.parseInt(process.env.PORT || '3456', 10);
server.listen(port, '127.0.0.1', () => {
  console.log(`DiscussingRoom visualizer running at http://127.0.0.1:${port}`);
});
