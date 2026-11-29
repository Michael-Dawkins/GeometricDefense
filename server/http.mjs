// Small HTTP helpers shared by the route modules.
import net from 'node:net';

/** An error that maps to an HTTP status. `message` is safe to show to clients. */
export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {Record<string, string>} [headers]
   */
  constructor(status, message, headers) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

/** Thrown when the client went away before the request was complete. */
export class AbortedError extends Error {
  constructor() {
    super('request aborted');
  }
}

/** How much of an oversized body we are willing to drain before cutting the socket. */
const DRAIN_LIMIT = 1024 * 1024;

/**
 * Read a request body with a hard size limit, enforced while streaming.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} limit bytes
 * @returns {Promise<Buffer>}
 */
export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    let over = false;
    /** @type {Buffer[]} */
    let chunks = [];

    const tooLarge = () => {
      over = true;
      chunks = [];
      settled = true;
      reject(new HttpError(413, 'request body too large', { Connection: 'close' }));
    };
    const onData = (/** @type {Buffer} */ chunk) => {
      size += chunk.length;
      if (over) {
        // Keep draining a little so the client can read our 413, then cut.
        if (size > limit + DRAIN_LIMIT) req.destroy();
        return;
      }
      if (size > limit) return tooLarge();
      chunks.push(chunk);
    };
    const onEnd = () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    };
    const onClose = () => {
      if (settled) return;
      settled = true;
      chunks = [];
      reject(new AbortedError());
    };

    req.on('data', onData);
    req.once('end', onEnd);
    req.once('close', onClose);
    req.once('error', onClose);

    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) tooLarge();
  });
}

/**
 * Parse a JSON body; throws a 400 without echoing any of the content.
 * @param {Buffer} buf
 */
export function parseJson(buf) {
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} value
 * @param {Record<string, string>} [headers]
 */
export function sendJson(res, status, value, headers) {
  sendBuffer(res, status, Buffer.from(JSON.stringify(value)), 'application/json; charset=utf-8', headers);
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {Buffer} body
 * @param {string} contentType
 * @param {Record<string, string>} [headers]
 */
export function sendBuffer(res, status, body, contentType, headers) {
  if (res.headersSent || res.destroyed) return;
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', body.length);
  res.setHeader('Cache-Control', 'no-store');
  if (headers) for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(res.req && res.req.method === 'HEAD' ? undefined : body);
}

/** @param {string | undefined} value */
export function isJsonContentType(value) {
  return typeof value === 'string' && /^application\/json\s*(;|$)/i.test(value.trim());
}

/** @param {string} addr */
function stripMapped(addr) {
  return addr.toLowerCase().startsWith('::ffff:') && net.isIPv4(addr.slice(7)) ? addr.slice(7) : addr;
}

/**
 * Loopback, RFC 1918, link-local and unique-local addresses: the peers we accept
 * an `X-Forwarded-For` header from (a reverse proxy / ingress on the same network).
 * @param {string} addr
 */
export function isPrivateAddress(addr) {
  const a = stripMapped(addr);
  if (net.isIPv4(a)) {
    const [x, y] = a.split('.').map(Number);
    return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254);
  }
  if (net.isIPv6(a)) {
    const l = a.toLowerCase();
    return l === '::1' || /^f[cd]/.test(l) || /^fe[89ab]/.test(l);
  }
  return false;
}

/**
 * The address used for rate limiting. `X-Forwarded-For` (first hop) is only
 * honoured when the direct peer is loopback/private.
 * @param {import('node:http').IncomingMessage} req
 * @returns {string}
 */
export function clientIp(req) {
  const socketAddr = stripMapped(req.socket?.remoteAddress || '') || 'unknown';
  if (isPrivateAddress(socketAddr)) {
    const xff = req.headers['x-forwarded-for'];
    const first = String(Array.isArray(xff) ? xff[0] : xff || '').split(',')[0].trim();
    if (first && net.isIP(first)) return stripMapped(first).toLowerCase();
  }
  return socketAddr;
}
