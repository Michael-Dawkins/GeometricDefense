// createApp(options) -> request handler. All state lives in the returned instance.
import { mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { resolveConfig } from './config.mjs';
import { AbortedError, HttpError, clientIp, isJsonContentType, parseJson, readBody, sendBuffer, sendJson } from './http.mjs';
import { Ledger } from './ledger.mjs';
import { RateLimiter } from './limits.mjs';
import { SAVE_ID, createSaveStore } from './saves.mjs';
import { createStaticHandler } from './static.mjs';
import { createTauntService, validateTaunt } from './taunt.mjs';

/**
 * @typedef {object} AppOptions
 * @property {Partial<import('./config.mjs').Config>} [config]
 * @property {typeof fetch} [fetch]   injected in tests; defaults to the global fetch
 * @property {() => number} [now]     epoch milliseconds; defaults to Date.now
 * @property {{ warn: Function, error: Function }} [logger]
 */

/**
 * @typedef {((req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>)
 *   & { close: () => Promise<void>, config: import('./config.mjs').Config }} App
 */

/**
 * @param {AppOptions} [options]
 * @returns {App}
 */
export function createApp(options = {}) {
  const config = resolveConfig(options.config);
  const now = options.now ?? Date.now;
  const logger = options.logger ?? console;
  const fetchImpl = options.fetch ?? globalThis.fetch;

  mkdirSync(config.dataDir, { recursive: true });
  const ledger = new Ledger({ file: path.join(config.dataDir, 'llm-ledger.json'), now, logger });
  const taunts = createTauntService({ config, fetch: fetchImpl, now, ledger, logger });
  const saves = createSaveStore({ dir: path.join(config.dataDir, 'saves'), maxSaves: config.maxSaves, now });
  const saveWrites = new RateLimiter({ max: config.saveRateMax, windowMs: config.saveRateWindowMs, now });
  const serveStatic = createStaticHandler({ root: config.staticDir });

  /** Reject every method not listed. */
  function allow(req, ...methods) {
    if (!methods.includes(req.method)) throw new HttpError(405, 'method not allowed', { Allow: methods.join(', ') });
  }

  async function handleTaunt(req, res) {
    allow(req, 'POST');
    if (!isJsonContentType(req.headers['content-type'])) throw new HttpError(415, 'Content-Type must be application/json');
    const input = validateTaunt(parseJson(await readBody(req, config.tauntBodyLimit)));
    sendJson(res, 200, await taunts.respond(input, clientIp(req)));
  }

  async function handleSave(req, res, id) {
    allow(req, 'GET', 'PUT');
    if (req.method === 'GET') {
      const body = await saves.get(id);
      if (!body) throw new HttpError(404, 'not found');
      sendBuffer(res, 200, body, 'application/json; charset=utf-8');
      return;
    }
    const limit = saveWrites.take(clientIp(req));
    if (!limit.allowed) throw new HttpError(429, 'too many writes', { 'Retry-After': String(limit.retryAfterSec) });
    const body = await readBody(req, config.saveBodyLimit);
    const value = parseJson(body);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'body must be a JSON object');
    sendJson(res, 200, await saves.put(id, body));
  }

  async function route(req, res) {
    const target = req.url || '/';
    const cut = target.search(/[?#]/);
    let pathname = cut === -1 ? target : target.slice(0, cut);

    // Each version of the game lives in its own folder ("/city-of-light/") and
    // calls the API relative to it: "/city-of-light/api/..." is "/api/...".
    const scoped = /^\/[a-z0-9][a-z0-9-]*(\/api(?:\/.*)?)$/.exec(pathname);
    if (scoped) pathname = scoped[1];

    // "/v2" -> "/v2/", so that the relative addresses inside the page resolve.
    if (/^\/[a-z0-9][a-z0-9-]*$/.test(pathname) && pathname !== '/healthz' && pathname !== '/api') {
      const page = path.join(config.staticDir, pathname.slice(1), 'index.html');
      if (await stat(page).then((s) => s.isFile(), () => false)) {
        res.writeHead(301, { Location: pathname + '/' + (cut === -1 ? '' : target.slice(cut)) });
        res.end();
        return;
      }
    }

    if (pathname === '/healthz') {
      allow(req, 'GET', 'HEAD');
      sendBuffer(res, 200, Buffer.from('ok'), 'text/plain; charset=utf-8');
      return;
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      if (pathname === '/api/taunt') return handleTaunt(req, res);
      if (pathname.startsWith('/api/save/')) {
        const id = pathname.slice('/api/save/'.length);
        if (SAVE_ID.test(id)) return handleSave(req, res, id);
      }
      throw new HttpError(404, 'not found');
    }
    return serveStatic(req, res, pathname);
  }

  /** @type {any} */
  const handler = async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.on('error', () => {}); // a client hanging up mid-response is not our problem
    try {
      await route(req, res);
    } catch (err) {
      if (err instanceof AbortedError || res.destroyed || res.writableEnded) return;
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof HttpError) {
        // Fixed, generic messages only: never echo anything from the request.
        sendJson(res, err.status, { error: err.message }, err.headers);
        return;
      }
      logger.error(`request failed: ${req.method} ${String(req.url).split('?')[0].slice(0, 120)}: ${err?.code || err?.name || 'error'}`);
      sendJson(res, 500, { error: 'internal error' });
    }
  };
  handler.config = config;
  /** Flush pending ledger writes (call on shutdown). */
  handler.close = () => ledger.flush();
  return handler;
}
