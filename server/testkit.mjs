// Test helpers (not part of the running server).
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createApp } from './app.mjs';

// The suite is written for the built-in runner (`node --test server/test/`). The
// repository's `npm test` (vitest) also matches *.test.mjs, so under vitest the
// same tests bind to vitest's equivalents instead of failing to register.
const runner = process.env.VITEST ? await import('vitest') : await import('node:test');
export const describe = runner.describe;
export const it = runner.it;
export const before = runner.before ?? runner.beforeAll;
export const after = runner.after ?? runner.afterAll;

export const silentLogger = { warn() {}, error() {} };

/**
 * Start an app on an ephemeral port with temporary static/data directories.
 * @param {{ config?: object, fetch?: any, now?: () => number, files?: Record<string, string | Buffer> }} [opts]
 */
export async function startApp({ config = {}, fetch: fetchImpl, now, files = {} } = {}) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'gd-server-'));
  const staticDir = path.join(tmp, 'dist');
  const dataDir = path.join(tmp, 'data');
  await mkdir(staticDir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(staticDir, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  const app = createApp({
    config: { staticDir, dataDir, ...config },
    fetch: fetchImpl ?? (() => Promise.reject(new Error('unexpected fetch'))),
    now,
    logger: silentLogger,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const url = `http://127.0.0.1:${port}`;

  return {
    app,
    url,
    tmp,
    staticDir,
    dataDir,
    /**
     * Raw request: the path is sent exactly as given (fetch would normalise "..").
     * @param {string} method @param {string} rawPath
     * @param {{ headers?: Record<string, string>, body?: string | Buffer }} [o]
     * @returns {Promise<{ status: number, headers: import('node:http').IncomingHttpHeaders, body: Buffer }>}
     */
    raw(method, rawPath, { headers = {}, body } = {}) {
      return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method, path: rawPath, headers, agent: false }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
          res.on('error', reject);
        });
        req.on('error', reject);
        req.end(body);
      });
    },
    /** POST JSON and parse the JSON answer. */
    async post(pathname, value, headers = {}) {
      const res = await fetch(url + pathname, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: typeof value === 'string' ? value : JSON.stringify(value),
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    async close() {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
      await app.close();
      await rm(tmp, { recursive: true, force: true });
    },
  };
}

/** A valid /api/taunt body; override any part. */
export function tauntBody(over = {}, stats = {}) {
  return {
    speaker: 'vega',
    stage: 4,
    mission: 'Threshold',
    outcome: 'win',
    ...over,
    stats: {
      livesLost: 0,
      waves: 10,
      waveReached: 10,
      seconds: 300,
      towers: { circle: 1, square: 0, triangle: 14 },
      types: { antimatter: 0, plasma: 12, ion: 3 },
      abilities: 2,
      evolutions: 1,
      sold: 0,
      bestCombo: 12,
      ...stats,
    },
  };
}

/**
 * Fake OpenAI `fetch`. `reply` is the text (or a function of the parsed request
 * body) or a full Response factory; every call is recorded in `calls`.
 * @param {string | ((body: any) => string | Response | Promise<Response>)} reply
 * @param {{ usage?: object | null, finishReason?: string }} [o]
 */
export function fakeOpenAI(reply = 'Fine work, Architect.', { usage = { prompt_tokens: 500, completion_tokens: 100 }, finishReason = 'stop' } = {}) {
  /** @type {{ url: string, init: any, body: any }[]} */
  const calls = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), init, body });
    const out = typeof reply === 'function' ? await reply(body) : reply;
    if (out instanceof Response) return out;
    return new Response(
      JSON.stringify({ choices: [{ message: { role: 'assistant', content: out }, finish_reason: finishReason }], ...(usage ? { usage } : {}) }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
  fn.calls = calls;
  return fn;
}
