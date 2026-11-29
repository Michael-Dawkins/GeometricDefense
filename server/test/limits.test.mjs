import assert from 'node:assert/strict';
import { describe, it } from '../testkit.mjs';
import { LruCache, RateLimiter } from '../limits.mjs';
import { clientIp, isPrivateAddress } from '../http.mjs';
import { loadConfig } from '../config.mjs';

describe('RateLimiter', () => {
  it('allows max hits per sliding window', () => {
    let t = 0;
    const rl = new RateLimiter({ max: 2, windowMs: 1000, now: () => t });
    assert.equal(rl.take('a').allowed, true);
    t = 600;
    assert.equal(rl.take('a').allowed, true);
    const blocked = rl.take('a');
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSec, 1);
    assert.equal(rl.take('b').allowed, true);
    t = 1001; // the first hit has left the window
    assert.equal(rl.take('a').allowed, true);
    assert.equal(rl.take('a').allowed, false);
  });

  it('prunes idle keys and stays bounded', () => {
    let t = 0;
    const rl = new RateLimiter({ max: 1, windowMs: 1000, now: () => t, maxKeys: 50 });
    for (let i = 0; i < 500; i++) rl.take(`ip-${i}`);
    assert.ok(rl.size <= 50);
    t = 5000;
    rl.take('fresh');
    assert.equal(rl.size, 1);
  });
});

describe('LruCache', () => {
  it('evicts the least recently used entry', () => {
    const c = new LruCache(2);
    c.set('a', 1);
    c.set('b', 2);
    assert.equal(c.get('a'), 1);
    c.set('c', 3);
    assert.equal(c.get('b'), undefined);
    assert.equal(c.get('a'), 1);
    assert.equal(c.get('c'), 3);
    assert.equal(c.size, 2);
  });
});

describe('client address', () => {
  const req = (remoteAddress, xff) => /** @type {any} */ ({ socket: { remoteAddress }, headers: xff ? { 'x-forwarded-for': xff } : {} });

  it('classifies private addresses', () => {
    for (const a of ['127.0.0.1', '10.42.0.7', '172.16.0.1', '172.31.255.1', '192.168.1.189', '::1', '::ffff:10.0.0.1', 'fd00::1', 'fe80::1']) assert.ok(isPrivateAddress(a), a);
    for (const a of ['8.8.8.8', '172.32.0.1', '203.0.113.5', '2001:db8::1', 'garbage', '']) assert.ok(!isPrivateAddress(a), a);
  });

  it('trusts X-Forwarded-For (first hop) only from private peers', () => {
    assert.equal(clientIp(req('::ffff:10.42.0.7', '203.0.113.5, 10.42.0.1')), '203.0.113.5');
    assert.equal(clientIp(req('127.0.0.1')), '127.0.0.1');
    assert.equal(clientIp(req('127.0.0.1', 'not-an-ip')), '127.0.0.1');
    assert.equal(clientIp(req('198.51.100.20', '203.0.113.5')), '198.51.100.20');
  });
});

describe('config', () => {
  it('has the documented defaults', () => {
    const c = loadConfig({});
    assert.equal(c.port, 8080);
    assert.equal(c.openaiModel, 'gpt-6.1-terra');
    assert.equal(c.openaiBaseUrl, 'https://api.openai.com/v1');
    assert.equal(c.llmDailyBudgetUsd, 0.5);
    assert.equal(c.llmPriceInPerMtok, 0.6);
    assert.equal(c.llmPriceOutPerMtok, 2.4);
    assert.equal(c.openaiApiKey, '');
    assert.match(c.staticDir, /dist$/);
    assert.match(c.dataDir, /data$/);
  });

  it('reads the environment and rejects nonsense', () => {
    const c = loadConfig({ PORT: '9000', LLM_DAILY_BUDGET_USD: '1.25', OPENAI_BASE_URL: 'http://llm.local/v1/', OPENAI_API_KEY: ' k ' });
    assert.equal(c.port, 9000);
    assert.equal(c.llmDailyBudgetUsd, 1.25);
    assert.equal(c.openaiBaseUrl, 'http://llm.local/v1');
    assert.equal(c.openaiApiKey, 'k');
    assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT/);
    assert.throws(() => loadConfig({ LLM_DAILY_BUDGET_USD: '-1' }), /LLM_DAILY_BUDGET_USD/);
  });
});
