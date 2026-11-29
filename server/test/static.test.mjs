import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it, startApp } from '../testkit.mjs';
import { parseRange } from '../static.mjs';

const INDEX = '<!doctype html><title>Geometric Defense</title>' + '<p>neon</p>'.repeat(200);
const BUNDLE = 'console.log("bundle");\n'.repeat(300);
const AUDIO = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

describe('static files', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let s;
  before(async () => {
    s = await startApp({
      files: {
        'index.html': INDEX,
        'v2/index.html': '<!doctype html><title>v2</title>',
        'v2/assets/index-9f8e7d6c.js': BUNDLE,
        'assets/index-a1b2c3d4.js': BUNDLE,
        'assets/index-a1b2c3d4.css': 'body{margin:0}',
        'assets/logo-ffff.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        'audio/shot.mp3': AUDIO,
        'audio/music.ogg': AUDIO,
        'manifest.webmanifest': '{"name":"Geometric Defense"}',
        'data.json': '{"a":1}',
        '.secret': 'hidden',
      },
    });
    await writeFile(path.join(s.tmp, 'outside.txt'), 'top secret');
    await symlink(path.join(s.tmp, 'outside.txt'), path.join(s.staticDir, 'link.txt'));
  });
  after(() => s.close());

  it('serves index.html at / with security headers and no-cache', async () => {
    const r = await s.raw('GET', '/');
    assert.equal(r.status, 200);
    assert.equal(r.body.toString(), INDEX);
    assert.match(r.headers['content-type'], /^text\/html/);
    assert.equal(r.headers['cache-control'], 'no-cache');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['referrer-policy'], 'no-referrer');
    assert.ok(r.headers.etag);
  });

  it('serves a version folder: its page, a redirect without the slash, its hashed bundles', async () => {
    const page = await s.raw('GET', '/v2/');
    assert.equal(page.status, 200);
    assert.match(page.body.toString(), /<title>v2<\/title>/);
    const bare = await s.raw('GET', '/v2?x=1');
    assert.equal(bare.status, 301);
    assert.equal(bare.headers.location, '/v2/?x=1');
    const bundle = await s.raw('GET', '/v2/assets/index-9f8e7d6c.js');
    assert.equal(bundle.headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.equal((await s.raw('GET', '/audio')).status, 404);
  });

  it('answers the API under a version folder too', async () => {
    const r = await s.raw('GET', '/v2/api/save/0123456789abcdef0123456789abcdef');
    assert.equal(r.status, 404);
    assert.match(r.headers['content-type'], /json/);
  });

  it('ignores the query string', async () => {
    const r = await s.raw('GET', '/index.html?v=3');
    assert.equal(r.status, 200);
  });

  it('answers 404 for unknown files, directories and dotfiles', async () => {
    for (const p of ['/nope.js', '/assets', '/assets/', '/.secret', '/audio//shot.mp3']) {
      const r = await s.raw('GET', p);
      assert.equal(r.status, 404, p);
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
    }
  });

  it('blocks path traversal', async () => {
    const attempts = [
      '/../outside.txt',
      '/assets/../../outside.txt',
      '/%2e%2e/outside.txt',
      '/%2e%2e%2foutside.txt',
      '/..%5coutside.txt',
      '/assets/..%2f..%2foutside.txt',
      '/index.html%00.png',
      '/%ZZ',
      '//etc/passwd',
      '/link.txt', // symlink pointing outside the root
    ];
    for (const p of attempts) {
      const r = await s.raw('GET', p);
      assert.equal(r.status, 404, p);
      assert.ok(!r.body.toString().includes('top secret'), p);
    }
  });

  it('supports ETag / If-None-Match', async () => {
    const first = await s.raw('GET', '/data.json');
    const etag = first.headers.etag;
    const second = await s.raw('GET', '/data.json', { headers: { 'If-None-Match': etag } });
    assert.equal(second.status, 304);
    assert.equal(second.body.length, 0);
    assert.equal(second.headers.etag, etag);
    const third = await s.raw('GET', '/data.json', { headers: { 'If-None-Match': '"something-else"' } });
    assert.equal(third.status, 200);
  });

  it('marks hashed bundles immutable and everything else no-cache', async () => {
    const immutable = 'public, max-age=31536000, immutable';
    assert.equal((await s.raw('GET', '/assets/index-a1b2c3d4.js')).headers['cache-control'], immutable);
    assert.equal((await s.raw('GET', '/assets/index-a1b2c3d4.css')).headers['cache-control'], immutable);
    assert.equal((await s.raw('GET', '/assets/logo-ffff.png')).headers['cache-control'], 'no-cache');
    assert.equal((await s.raw('GET', '/data.json')).headers['cache-control'], 'no-cache');
    assert.equal((await s.raw('GET', '/audio/shot.mp3')).headers['cache-control'], 'no-cache');
  });

  it('uses the right MIME types', async () => {
    const type = async (p) => (await s.raw('GET', p)).headers['content-type'];
    assert.match(await type('/manifest.webmanifest'), /^application\/manifest\+json/);
    assert.match(await type('/assets/index-a1b2c3d4.js'), /^text\/javascript/);
    assert.match(await type('/assets/index-a1b2c3d4.css'), /^text\/css/);
    assert.equal(await type('/assets/logo-ffff.png'), 'image/png');
    assert.equal(await type('/audio/shot.mp3'), 'audio/mpeg');
    assert.equal(await type('/audio/music.ogg'), 'audio/ogg');
  });

  it('compresses text with gzip and brotli when accepted', async () => {
    const gz = await s.raw('GET', '/assets/index-a1b2c3d4.js', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(gz.headers['content-encoding'], 'gzip');
    assert.equal(gz.headers.vary, 'Accept-Encoding');
    assert.equal(zlib.gunzipSync(gz.body).toString(), BUNDLE);
    assert.ok(gz.body.length < BUNDLE.length);

    const br = await s.raw('GET', '/assets/index-a1b2c3d4.js', { headers: { 'Accept-Encoding': 'gzip, deflate, br' } });
    assert.equal(br.headers['content-encoding'], 'br');
    assert.equal(zlib.brotliDecompressSync(br.body).toString(), BUNDLE);

    const again = await s.raw('GET', '/assets/index-a1b2c3d4.js', { headers: { 'Accept-Encoding': 'br' } });
    assert.deepEqual(again.body, br.body); // from the in-memory cache

    const plain = await s.raw('GET', '/assets/index-a1b2c3d4.js', { headers: { 'Accept-Encoding': 'gzip;q=0' } });
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(plain.body.toString(), BUNDLE);

    const audio = await s.raw('GET', '/audio/shot.mp3', { headers: { 'Accept-Encoding': 'gzip, br' } });
    assert.equal(audio.headers['content-encoding'], undefined);
  });

  it('serves byte ranges of audio files', async () => {
    const full = await s.raw('GET', '/audio/shot.mp3');
    assert.equal(full.status, 200);
    assert.equal(full.headers['accept-ranges'], 'bytes');
    assert.deepEqual(full.body, AUDIO);

    const r = await s.raw('GET', '/audio/shot.mp3', { headers: { Range: 'bytes=0-1' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers['content-range'], 'bytes 0-1/1000');
    assert.equal(r.headers['content-length'], '2');
    assert.deepEqual(r.body, AUDIO.subarray(0, 2));

    const mid = await s.raw('GET', '/audio/shot.mp3', { headers: { Range: 'bytes=100-199' } });
    assert.deepEqual(mid.body, AUDIO.subarray(100, 200));

    const open = await s.raw('GET', '/audio/shot.mp3', { headers: { Range: 'bytes=990-' } });
    assert.equal(open.headers['content-range'], 'bytes 990-999/1000');
    assert.deepEqual(open.body, AUDIO.subarray(990));

    const suffix = await s.raw('GET', '/audio/shot.mp3', { headers: { Range: 'bytes=-10' } });
    assert.equal(suffix.headers['content-range'], 'bytes 990-999/1000');

    const clamped = await s.raw('GET', '/audio/shot.mp3', { headers: { Range: 'bytes=500-99999' } });
    assert.equal(clamped.headers['content-range'], 'bytes 500-999/1000');

    const beyond = await s.raw('GET', '/audio/shot.mp3', { headers: { Range: 'bytes=1000-1001' } });
    assert.equal(beyond.status, 416);
    assert.equal(beyond.headers['content-range'], 'bytes */1000');

    const stale = await s.raw('GET', '/audio/shot.mp3', { headers: { Range: 'bytes=0-1', 'If-Range': '"old"' } });
    assert.equal(stale.status, 200);
    assert.equal(stale.body.length, 1000);
  });

  it('parses ranges', () => {
    assert.deepEqual(parseRange('bytes=0-0', 10), { start: 0, end: 0 });
    assert.equal(parseRange('bytes=5-2', 10), 'unsatisfiable');
    assert.equal(parseRange('bytes=-0', 10), 'unsatisfiable');
    assert.equal(parseRange('bytes=0-1,4-5', 10), null);
    assert.equal(parseRange('items=0-1', 10), null);
    assert.equal(parseRange(undefined, 10), null);
  });

  it('supports HEAD', async () => {
    const page = await s.raw('HEAD', '/');
    assert.equal(page.status, 200);
    assert.equal(page.headers['content-length'], String(Buffer.byteLength(INDEX)));
    assert.equal(page.body.length, 0);
    const audio = await s.raw('HEAD', '/audio/shot.mp3');
    assert.equal(audio.status, 200);
    assert.equal(audio.headers['content-length'], '1000');
    assert.equal(audio.body.length, 0);
    assert.equal((await s.raw('HEAD', '/missing')).status, 404);
  });

  it('rejects other methods on static paths', async () => {
    const r = await s.raw('POST', '/index.html');
    assert.equal(r.status, 405);
    assert.equal(r.headers.allow, 'GET, HEAD');
  });

  it('answers /healthz', async () => {
    const r = await s.raw('GET', '/healthz');
    assert.equal(r.status, 200);
    assert.equal(r.body.toString(), 'ok');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  });

  it('answers 404 JSON for unknown API routes', async () => {
    const r = await s.raw('GET', '/api/saves');
    assert.equal(r.status, 404);
    assert.match(r.headers['content-type'], /json/);
  });
});

describe('static files without a build', () => {
  it('answers 404 when STATIC_DIR does not exist', async () => {
    const s = await startApp({ config: { staticDir: '/nonexistent/gd-dist' } });
    try {
      assert.equal((await s.raw('GET', '/')).status, 404);
      assert.equal((await s.raw('GET', '/healthz')).status, 200);
    } finally {
      await s.close();
    }
  });
});
