// Static file serving for the built single-page game.
import { promises as fsp, createReadStream } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const gzip = promisify(zlib.gzip);
const brotli = promisify(zlib.brotliCompress);

/** extension -> [content type, compressible] */
const TYPES = {
  '.html': ['text/html; charset=utf-8', true],
  '.js': ['text/javascript; charset=utf-8', true],
  '.mjs': ['text/javascript; charset=utf-8', true],
  '.css': ['text/css; charset=utf-8', true],
  '.json': ['application/json; charset=utf-8', true],
  '.map': ['application/json; charset=utf-8', true],
  '.webmanifest': ['application/manifest+json; charset=utf-8', true],
  '.svg': ['image/svg+xml', true],
  '.txt': ['text/plain; charset=utf-8', true],
  '.png': ['image/png', false],
  '.webp': ['image/webp', false],
  '.jpg': ['image/jpeg', false],
  '.jpeg': ['image/jpeg', false],
  '.ico': ['image/x-icon', false],
  '.wav': ['audio/wav', false],
  '.mp3': ['audio/mpeg', false],
  '.ogg': ['audio/ogg', false],
  '.ttf': ['font/ttf', false],
  '.woff': ['font/woff', false],
  '.woff2': ['font/woff2', false],
  '.wasm': ['application/wasm', false],
};

// Bundles with a content hash in their name, at the root or inside one version folder.
const HASHED = /^(\/[\w-]+)?\/assets\/[^/]+\.(js|css)$/;
const MIN_COMPRESS = 512;

/** @param {string | string[] | undefined} header */
function acceptedEncodings(header) {
  const out = new Set();
  for (const part of String(header || '').split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    if (q && !(parseFloat(q.slice(2)) > 0)) continue;
    if (name) out.add(name);
  }
  return out;
}

/** Weak comparison of an If-None-Match / If-Range value against our ETag. */
function etagMatches(header, etag) {
  if (!header) return false;
  const bare = (/** @type {string} */ s) => s.trim().replace(/^W\//, '');
  const value = String(header).trim();
  if (value === '*') return true;
  return value.split(',').some((v) => bare(v) === bare(etag));
}

/**
 * Parse a single `bytes=` range. Returns null (ignore, send everything),
 * 'unsatisfiable', or the inclusive byte positions.
 * @param {string | undefined} header
 * @param {number} size
 * @returns {null | 'unsatisfiable' | { start: number, end: number }}
 */
export function parseRange(header, size) {
  if (!header || size === 0) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (suffix === 0) return 'unsatisfiable';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (!Number.isSafeInteger(start) || start >= size || start > end) return 'unsatisfiable';
  }
  return { start, end };
}

/**
 * @param {{ root: string, maxCompressFile?: number, cacheBytes?: number, cacheEntries?: number }} opts
 */
export function createStaticHandler({ root, maxCompressFile = 4 * 1024 * 1024, cacheBytes = 48 * 1024 * 1024, cacheEntries = 512 }) {
  const absRoot = path.resolve(root);
  /** @type {Promise<string> | null} */
  let realRootPromise = null;
  /** @type {Map<string, { promise: Promise<Buffer>, size: number }>} compressed bodies, LRU */
  const cache = new Map();
  let cachedBytes = 0;

  function realRoot() {
    if (!realRootPromise) {
      realRootPromise = fsp.realpath(absRoot).catch((err) => {
        realRootPromise = null;
        throw err;
      });
    }
    return realRootPromise;
  }

  /**
   * Map a raw request path to a regular file inside the root, or null.
   * @param {string} rawPath
   */
  async function locate(rawPath) {
    let p;
    try {
      p = decodeURIComponent(rawPath);
    } catch {
      return null;
    }
    if (!p.startsWith('/') || p.includes('\0') || p.includes('\\')) return null;
    // A folder address ("/", "/v2/") means the page inside it.
    if (p.endsWith('/')) p += 'index.html';
    // No empty, "." / ".." or hidden segments; no directory listings.
    if (p.split('/').slice(1).some((seg) => seg === '' || seg.startsWith('.'))) return null;
    const file = path.resolve(absRoot, '.' + p);
    if (!file.startsWith(absRoot + path.sep)) return null;
    try {
      const [real, rr] = await Promise.all([fsp.realpath(file), realRoot()]);
      if (!real.startsWith(rr + path.sep)) return null; // symlink escaping the root
      const stat = await fsp.stat(real);
      if (!stat.isFile()) return null;
      return { file: real, stat, pathname: p };
    } catch {
      return null;
    }
  }

  function evict() {
    while ((cachedBytes > cacheBytes || cache.size > cacheEntries) && cache.size) {
      const [key, entry] = cache.entries().next().value;
      cache.delete(key);
      cachedBytes -= entry.size;
    }
  }

  /**
   * @param {string} file @param {string} etag @param {'br' | 'gzip'} enc
   * @returns {Promise<Buffer>}
   */
  function compressed(file, etag, enc) {
    const key = `${file}\0${etag}\0${enc}`;
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit.promise;
    }
    const promise = fsp.readFile(file).then((raw) =>
      enc === 'br'
        ? brotli(raw, {
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: 9,
              [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
            },
          })
        : gzip(raw, { level: 9 }),
    );
    const entry = { promise, size: 0 };
    cache.set(key, entry);
    promise.then(
      (buf) => {
        if (cache.get(key) !== entry) return;
        entry.size = buf.length;
        cachedBytes += buf.length;
        evict();
      },
      () => {
        if (cache.get(key) === entry) cache.delete(key);
      },
    );
    return promise;
  }

  /**
   * Serve `rawPath` (the request target without query string).
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string} rawPath
   */
  return async function serveStatic(req, res, rawPath) {
    const head = req.method === 'HEAD';
    if (req.method !== 'GET' && !head) {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('method not allowed');
      return;
    }
    const found = await locate(rawPath);
    if (!found) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(head ? undefined : 'not found');
      return;
    }
    const { file, stat, pathname } = found;
    const [type, compressible] = TYPES[path.extname(file).toLowerCase()] ?? ['application/octet-stream', false];
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

    res.setHeader('Content-Type', type);
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', stat.mtime.toUTCString());
    res.setHeader('Cache-Control', HASHED.test(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (compressible) res.setHeader('Vary', 'Accept-Encoding');

    if (etagMatches(req.headers['if-none-match'], etag)) {
      res.statusCode = 304;
      res.end();
      return;
    }

    // Text: whole (optionally compressed) buffer.
    if (compressible && stat.size <= maxCompressFile) {
      const accepted = acceptedEncodings(req.headers['accept-encoding']);
      const enc = stat.size < MIN_COMPRESS ? null : accepted.has('br') ? 'br' : accepted.has('gzip') ? 'gzip' : null;
      let body = enc ? await compressed(file, etag, enc) : null;
      if (body && body.length < stat.size) res.setHeader('Content-Encoding', /** @type {string} */ (enc));
      else body = await fsp.readFile(file);
      res.setHeader('Content-Length', body.length);
      res.statusCode = 200;
      res.end(head ? undefined : body);
      return;
    }

    // Binary (audio, images, fonts): streamed, with Range support.
    res.setHeader('Accept-Ranges', 'bytes');
    const ifRange = req.headers['if-range'];
    const range = !ifRange || etagMatches(ifRange, etag) ? parseRange(req.headers.range, stat.size) : null;
    if (range === 'unsatisfiable') {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}`, 'Content-Length': 0 });
      res.end();
      return;
    }
    const start = range ? range.start : 0;
    const end = range ? range.end : stat.size - 1;
    if (range) {
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    } else {
      res.statusCode = 200;
    }
    res.setHeader('Content-Length', end - start + 1);
    if (head || stat.size === 0) {
      res.end();
      return;
    }
    await new Promise((resolve) => {
      const stream = createReadStream(file, { start, end });
      stream.once('error', () => {
        res.destroy(); // headers are gone already; cut rather than send a short body
        resolve(undefined);
      });
      res.once('close', () => {
        stream.destroy();
        resolve(undefined);
      });
      stream.pipe(res);
    });
  };
}
