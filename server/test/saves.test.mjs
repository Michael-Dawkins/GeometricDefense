import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { startApp } from '../testkit.mjs';

const ID = '0123456789abcdef0123456789abcdef';
const put = (s, id, body, headers = {}) => s.raw('PUT', `/api/save/${id}`, { headers: { 'Content-Type': 'application/json', ...headers }, body });

describe('saves', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let s;
  const clock = { t: Date.UTC(2026, 10, 29, 12, 0, 0) };
  before(async () => {
    s = await startApp({ now: () => clock.t });
  });
  after(() => s.close());

  it('round-trips a save', async () => {
    assert.equal((await s.raw('GET', `/api/save/${ID}`)).status, 404);

    const body = '{ "stage": 3, "stars": [1, 2, 3], "name": "Zoë" }';
    const w = await put(s, ID, body);
    assert.equal(w.status, 200);
    assert.deepEqual(JSON.parse(w.body.toString()), { ok: true, updated: '2026-11-29T12:00:00.000Z' });

    const r = await s.raw('GET', `/api/save/${ID}`);
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], /^application\/json/);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.body.toString(), body); // raw body, byte for byte

    assert.equal(await readFile(path.join(s.dataDir, 'saves', `${ID}.json`), 'utf8'), body);
  });

  it('overwrites atomically and leaves no temp files', async () => {
    await put(s, ID, '{"stage":4}');
    await put(s, ID, '{"stage":5}');
    assert.equal((await s.raw('GET', `/api/save/${ID}`)).body.toString(), '{"stage":5}');
    assert.deepEqual(await readdir(path.join(s.dataDir, 'saves')), [`${ID}.json`]);
  });

  it('answers 404 for invalid ids', async () => {
    const ids = ['abc', ID.toUpperCase(), ID + '0', ID.slice(1), ID.slice(0, 31) + 'g', `${ID}.json`, '..%2f' + ID, `${ID}/x`, ''];
    for (const id of ids) {
      assert.equal((await s.raw('GET', `/api/save/${id}`)).status, 404, id);
      assert.equal((await put(s, id, '{}')).status, 404, id);
    }
  });

  it('rejects bodies that are not a JSON object', async () => {
    for (const body of ['', 'not json', '[1,2]', '"text"', '42', 'null', '{"a":']) {
      const r = await put(s, ID, body);
      assert.equal(r.status, 400, body);
      assert.ok(!r.body.toString().includes('not json'));
    }
    assert.equal((await s.raw('GET', `/api/save/${ID}`)).body.toString(), '{"stage":5}');
  });

  it('rejects oversized bodies', async () => {
    const big = JSON.stringify({ blob: 'x'.repeat(64 * 1024) });
    assert.equal((await put(s, ID, big)).status, 413);
    // Same thing when the size is not announced up front.
    assert.equal((await put(s, ID, big, { 'Transfer-Encoding': 'chunked' })).status, 413);
    const ok = JSON.stringify({ blob: 'x'.repeat(60 * 1024) });
    assert.equal((await put(s, ID, ok)).status, 200);
  });

  it('has no listing endpoint and only allows GET and PUT', async () => {
    assert.equal((await s.raw('GET', '/api/save/')).status, 404);
    assert.equal((await s.raw('GET', '/api/save')).status, 404);
    const del = await s.raw('DELETE', `/api/save/${ID}`);
    assert.equal(del.status, 405);
    assert.equal(del.headers.allow, 'GET, PUT');
  });
});

describe('save limits', () => {
  it('refuses new ids beyond the file limit but still updates existing ones', async () => {
    const s = await startApp({ config: { maxSaves: 3 } });
    try {
      const id = (n) => String(n).padStart(32, '0');
      for (let n = 1; n <= 3; n++) assert.equal((await put(s, id(n), '{}')).status, 200);
      assert.equal((await put(s, id(4), '{}')).status, 507);
      assert.equal((await s.raw('GET', `/api/save/${id(4)}`)).status, 404);
      assert.equal((await put(s, id(2), '{"v":2}')).status, 200);
      assert.equal((await readdir(path.join(s.dataDir, 'saves'))).length, 3);
    } finally {
      await s.close();
    }
  });

  it('counts the files already on disk at startup', async () => {
    const s = await startApp({ config: { maxSaves: 1 } });
    try {
      assert.equal((await put(s, 'a'.repeat(32), '{}')).status, 200);
      const { createApp } = await import('../app.mjs');
      const second = createApp({ config: { ...s.app.config }, logger: { warn() {}, error() {} } });
      const http = await import('node:http');
      const server = http.createServer(second);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/save/${'b'.repeat(32)}`, { method: 'PUT', body: '{}' });
      assert.equal(res.status, 507);
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    } finally {
      await s.close();
    }
  });

  it('rate-limits writes per IP with 429', async () => {
    const clock = { t: 1_800_000_000_000 };
    const s = await startApp({ now: () => clock.t, config: { saveRateMax: 3 } });
    try {
      const id = 'c'.repeat(32);
      for (let n = 0; n < 3; n++) assert.equal((await put(s, id, '{}')).status, 200);
      const blocked = await put(s, id, '{}');
      assert.equal(blocked.status, 429);
      assert.equal(blocked.headers['retry-after'], '600');
      // Reads are not limited; another client (behind the local proxy) is not affected.
      assert.equal((await s.raw('GET', `/api/save/${id}`)).status, 200);
      assert.equal((await put(s, id, '{}', { 'X-Forwarded-For': '203.0.113.9, 10.0.0.1' })).status, 200);
      clock.t += 10 * 60 * 1000 + 1;
      assert.equal((await put(s, id, '{}')).status, 200);
    } finally {
      await s.close();
    }
  });
});
