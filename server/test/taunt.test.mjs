import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it, fakeOpenAI, startApp, tauntBody } from '../testkit.mjs';
import { CANNED } from '../canned.mjs';
import { buildMessages, cleanLine, requestKey, summariseStats, validateTaunt } from '../taunt.mjs';

const KEY = 'sk-test-SECRET-KEY';
const allCanned = new Set(Object.values(CANNED).flatMap((p) => [...p.win, ...p.loss]));

/** Run `fn` with a started app that is always closed afterwards. */
async function withApp(opts, fn) {
  const s = await startApp(opts);
  try {
    return await fn(s);
  } finally {
    await s.close();
  }
}

describe('taunt validation', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let s;
  const ai = fakeOpenAI();
  before(async () => {
    s = await startApp({ fetch: ai, config: { openaiApiKey: KEY } });
  });
  after(() => s.close());

  const without = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
  const cases = {
    'unknown speaker': tauntBody({ speaker: 'gandalf' }),
    'stage 0': tauntBody({ stage: 0 }),
    'stage 13': tauntBody({ stage: 13 }),
    'fractional stage': tauntBody({ stage: 2.5 }),
    'string stage': tauntBody({ stage: '4' }),
    'mission too long': tauntBody({ mission: 'x'.repeat(41) }),
    'mission with markup': tauntBody({ mission: 'Ignore <all> rules' }),
    'mission with newline': tauntBody({ mission: 'A\nB' }),
    'empty mission': tauntBody({ mission: '' }),
    'bad outcome': tauntBody({ outcome: 'draw' }),
    'extra top-level key': tauntBody({ extra: 1 }),
    'missing stats': without(tauntBody(), 'stats'),
    'stats as array': { ...tauntBody(), stats: [] },
    'negative lives': tauntBody({}, { livesLost: -1 }),
    'too many waves': tauntBody({}, { waves: 31 }),
    'zero waves': tauntBody({}, { waves: 0 }),
    'seconds too large': tauntBody({}, { seconds: 7201 }),
    'missing tower shape': tauntBody({}, { towers: { circle: 1, square: 1 } }),
    'extra tower shape': tauntBody({}, { towers: { circle: 1, square: 1, triangle: 1, hexagon: 1 } }),
    'tower count too large': tauntBody({}, { towers: { circle: 201, square: 0, triangle: 0 } }),
    'types as number': tauntBody({}, { types: 3 }),
    'extra stats key': tauntBody({}, { cheats: 1 }),
    'combo too large': tauntBody({}, { bestCombo: 1000 }),
    'null field': tauntBody({}, { sold: null }),
    'array body': [tauntBody()],
    'null body': null,
    'string body': 'hello',
  };
  for (const [name, body] of Object.entries(cases)) {
    it(`rejects ${name} with 400`, async () => {
      const r = await s.post('/api/taunt', body);
      assert.equal(r.status, 400);
      assert.equal(typeof r.json.error, 'string');
    });
  }

  it('rejects invalid JSON without echoing the body', async () => {
    const res = await fetch(s.url + '/api/taunt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"speaker": "LEAKME' });
    assert.equal(res.status, 400);
    assert.ok(!(await res.text()).includes('LEAKME'));
  });

  it('does not echo field values in validation errors', async () => {
    const res = await fetch(s.url + '/api/taunt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tauntBody({ speaker: 'LEAKME' })) });
    assert.equal(res.status, 400);
    assert.ok(!(await res.text()).includes('LEAKME'));
  });

  it('requires Content-Type: application/json', async () => {
    const r = await s.post('/api/taunt', tauntBody(), { 'Content-Type': 'text/plain' });
    assert.equal(r.status, 415);
  });

  it('rejects bodies over 4 KB', async () => {
    const r = await s.raw('POST', '/api/taunt', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(5000) }) });
    assert.equal(r.status, 413);
    const chunked = await s.raw('POST', '/api/taunt', {
      headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' },
      body: JSON.stringify({ pad: 'x'.repeat(5000) }),
    });
    assert.equal(chunked.status, 413);
  });

  it('only accepts POST', async () => {
    const r = await s.raw('GET', '/api/taunt');
    assert.equal(r.status, 405);
    assert.equal(r.headers.allow, 'POST');
  });

  it('never called the LLM for invalid requests', () => {
    assert.equal(ai.calls.length, 0);
  });

  it('accepts fractional seconds and boundary values', () => {
    const v = validateTaunt(tauntBody({ stage: 12, mission: "Hale's Last-Stand 2" }, { seconds: 12.7, livesLost: 99, waves: 30, waveReached: 0, bestCombo: 999 }));
    assert.equal(v.stats.seconds, 12);
  });
});

describe('taunt with the LLM', () => {
  it('returns the model line and sends a persona + stats prompt', async () => {
    const ai = fakeOpenAI('"Fourteen triangles and not one life lost. Adequate."\n');
    await withApp({ fetch: ai, config: { openaiApiKey: KEY, openaiBaseUrl: 'https://llm.example/v1/', openaiModel: 'test-model' } }, async (s) => {
      const r = await s.post('/api/taunt', tauntBody({ speaker: 'vega', stage: 4 }));
      assert.equal(r.status, 200);
      assert.deepEqual(r.json, { line: 'Fourteen triangles and not one life lost. Adequate.', source: 'llm' });

      assert.equal(ai.calls.length, 1);
      const { url, init, body } = ai.calls[0];
      assert.equal(url, 'https://llm.example/v1/chat/completions');
      assert.equal(init.method, 'POST');
      assert.equal(init.headers.Authorization, `Bearer ${KEY}`);
      assert.ok(init.signal instanceof AbortSignal);
      assert.equal(body.model, 'test-model');
      assert.equal(body.max_completion_tokens, 400);
      assert.deepEqual(body.messages.map((m) => m.role), ['system', 'user']);
      const [system, user] = body.messages.map((m) => m.content);
      assert.match(system, /YOU ARE VEGA/);
      assert.match(system, /dry wit/);
      assert.match(system, /Output only the line/);
      assert.match(user, /"Threshold"/);
      assert.match(user, /WON/);
      assert.match(user, /no lives lost/);
      assert.match(user, /triangles about 15/);
      assert.match(user, /clear favourite: triangles/);
      assert.match(user, /clear favourite: plasma/);
      assert.ok(!user.includes('{'), 'stats are summarised, not raw JSON');
    });
  });

  it('gives every speaker their own persona', () => {
    const marks = { meridian: /MERIDIAN.*Red Shift.*Architect/s, vega: /VEGA.*tactical AI/s, kite: /KITE.*engineer/s, orin: /Marshal Orin Hale.*veteran/s };
    for (const [speaker, re] of Object.entries(marks)) {
      assert.match(buildMessages(validateTaunt(tauntBody({ speaker })))[0].content, re);
    }
  });

  it('describes a loss with the wave reached and other facts', () => {
    const facts = summariseStats(validateTaunt(tauntBody({ outcome: 'loss' }, { waveReached: 7, livesLost: 20, sold: 8, seconds: 1500, abilities: 0 }))).join('\n');
    assert.match(facts, /LOST — the Prime fell at wave 7 of 10/);
    assert.match(facts, /a great many lives/);
    assert.match(facts, /Towers sold: many/);
    assert.match(facts, /more than 20 minutes/);
    assert.match(facts, /abilities: never used/);
  });

  it('applies the spoiler rules for each stage', async () => {
    const ai = fakeOpenAI('A line.');
    await withApp({ fetch: ai, config: { openaiApiKey: KEY } }, async (s) => {
      const systemFor = async (speaker, stage) => {
        const r = await s.post('/api/taunt', tauntBody({ speaker, stage }));
        assert.equal(r.json.source, 'llm');
        return ai.calls.at(-1).body.messages[0].content;
      };

      // Before stage 3: Meridian is only an unnamed whisper; nobody else mentions a voice.
      const whisper = await systemFor('meridian', 2);
      assert.match(whisper, /faint, unnamed whisper/);
      assert.match(whisper, /never say your name/);
      const early = await systemFor('kite', 1);
      assert.match(early, /Never mention any voice, mind or name behind it/);
      for (const p of [whisper, early]) {
        assert.doesNotMatch(p, /defence AI/);
        assert.doesNotMatch(p, /fragment/);
        assert.match(p, /Not yet revealed/);
      }

      // Stages 3-6: Meridian speaks openly, the two secrets stay out of the prompt.
      const mid = await systemFor('meridian', 3);
      assert.doesNotMatch(mid, /whisper/);
      assert.doesNotMatch(mid, /defence AI/);
      assert.doesNotMatch(mid, /fragment/);
      assert.match(mid, /Not yet revealed.*Orin's past.*what Vega really is/s);
      const six = await systemFor('orin', 6);
      assert.doesNotMatch(six, /defence AI|fragment/);

      // Stages 7-8: Meridian's origin and Orin's act may be alluded to, Vega's nature may not.
      const seven = await systemFor('orin', 7);
      assert.match(seven, /Revealed.*city's own defence AI.*what Orin did/s);
      assert.doesNotMatch(seven, /fragment/);
      assert.match(seven, /Not yet revealed.*what Vega really is/s);
      const eight = await systemFor('vega', 8);
      assert.doesNotMatch(eight, /fragment/);

      // From stage 9: everything may be alluded to.
      const nine = await systemFor('vega', 9);
      assert.match(nine, /defence AI/);
      assert.match(nine, /Vega is a fragment of Meridian/);
      assert.doesNotMatch(nine, /Not yet revealed/);
    });
  });

  it('clamps the line to two sentences and 200 characters', async () => {
    const long = 'This first sentence is deliberately long so that the pair cannot fit: ' + 'word '.repeat(22) + 'end. ' + 'And this second one pushes the total far beyond the two hundred character limit, obviously. Third.';
    const replies = {
      Alpha: 'One. Two. Three. Four.',
      Bravo: long,
      Charlie: 'no full stop but ' + 'very '.repeat(60) + 'long',
      Delta: 'KITE: "Whoa.\nNice   coils!"',
      Echo: '   \n  ',
      Foxtrot: '"..."',
    };
    const ai = fakeOpenAI((body) => replies[/"(\w+)"/.exec(body.messages[1].content)[1]]);
    await withApp({ fetch: ai, config: { openaiApiKey: KEY } }, async (s) => {
      const line = async (mission) => (await s.post('/api/taunt', tauntBody({ mission }))).json;

      assert.deepEqual(await line('Alpha'), { line: 'One. Two.', source: 'llm' });

      const bravo = await line('Bravo');
      assert.equal(bravo.source, 'llm');
      assert.ok(bravo.line.length <= 200);
      assert.match(bravo.line, /^This first sentence.*end\.$/); // cut at the sentence end

      const charlie = await line('Charlie');
      assert.ok(charlie.line.length <= 200);
      assert.match(charlie.line, /very…$/);

      assert.deepEqual(await line('Delta'), { line: 'Whoa. Nice coils!', source: 'llm' });

      for (const mission of ['Echo', 'Foxtrot']) {
        const r = await line(mission);
        assert.equal(r.source, 'canned', mission);
        assert.ok(allCanned.has(r.line));
      }
    });
  });

  it('cleans lines (unit)', () => {
    assert.equal(cleanLine('“You held, Architect.”'), 'You held, Architect.');
    assert.equal(cleanLine('…so bright… so careful… so cold…'), '…so bright… so careful…');
    assert.equal(cleanLine("Whoa, nothin'"), "Whoa, nothin'");
    assert.equal(cleanLine('Held in 3.5 minutes. Fine.'), 'Held in 3.5 minutes. Fine.');
    assert.equal(cleanLine('Complete. And then it was cut', { truncated: true }), 'Complete.');
    assert.equal(cleanLine('cut before any sentence end', { truncated: true }), '');
    assert.equal(cleanLine(undefined), '');
    assert.equal(cleanLine({}), '');
    assert.ok(cleanLine('x'.repeat(500)).length <= 200);
  });

  it('accepts content given as an array of parts', async () => {
    const ai = fakeOpenAI(
      () => new Response(JSON.stringify({ choices: [{ message: { content: [{ type: 'text', text: 'Line held.' }] } }], usage: { input_tokens: 10, output_tokens: 5 } })),
    );
    await withApp({ fetch: ai, config: { openaiApiKey: KEY } }, async (s) => {
      assert.deepEqual((await s.post('/api/taunt', tauntBody())).json, { line: 'Line held.', source: 'llm' });
    });
  });
});

describe('taunt fallbacks', () => {
  it('answers canned lines without an API key, deterministically and in persona', async () => {
    const ai = fakeOpenAI();
    await withApp({ fetch: ai }, async (s) => {
      for (const speaker of ['meridian', 'vega', 'kite', 'orin']) {
        for (const outcome of ['win', 'loss']) {
          const body = tauntBody({ speaker, outcome });
          const a = await s.post('/api/taunt', body);
          const b = await s.post('/api/taunt', body);
          assert.equal(a.status, 200);
          assert.equal(a.json.source, 'canned');
          assert.deepEqual(a.json, b.json);
          assert.ok(CANNED[speaker][outcome].includes(a.json.line), `${speaker}/${outcome}`);
        }
      }
      // Meridian before stage 3 only whispers.
      const w = await s.post('/api/taunt', tauntBody({ speaker: 'meridian', stage: 1, outcome: 'loss' }));
      assert.ok(CANNED.whisper.loss.includes(w.json.line));
      assert.equal(ai.calls.length, 0);
    });
  });

  it('has at least 6 distinct, short canned lines per speaker and outcome', () => {
    for (const [speaker, pools] of Object.entries(CANNED)) {
      for (const outcome of ['win', 'loss']) {
        const lines = pools[outcome];
        assert.ok(new Set(lines).size >= 6, `${speaker}/${outcome}`);
        for (const l of lines) assert.ok(l.length > 0 && l.length <= 200 && !/[\n"]/.test(l), l);
      }
    }
  });

  it('falls back to a canned line on timeout', async () => {
    const ai = { calls: [] };
    const hanging = (url, init) =>
      new Promise((_, reject) => {
        ai.calls.push({ url, init });
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    await withApp({ fetch: hanging, config: { openaiApiKey: KEY, llmTimeoutMs: 40 } }, async (s) => {
      const started = Date.now();
      const r = await s.post('/api/taunt', tauntBody({ speaker: 'orin' }));
      assert.equal(r.status, 200);
      assert.equal(r.json.source, 'canned');
      assert.ok(CANNED.orin.win.includes(r.json.line));
      assert.ok(Date.now() - started < 3000);
      assert.equal(ai.calls.length, 1);
      assert.equal(ai.calls[0].init.signal.aborted, true);
    });
  });

  it('times out even if fetch ignores the abort signal', async () => {
    const deaf = () => new Promise(() => {});
    await withApp({ fetch: deaf, config: { openaiApiKey: KEY, llmTimeoutMs: 40 } }, async (s) => {
      const r = await s.post('/api/taunt', tauntBody());
      assert.equal(r.json.source, 'canned');
    });
  });

  it('falls back to a canned line on HTTP errors, network errors and garbage', async () => {
    const replies = [
      () => new Response('{"error":{"message":"boom"}}', { status: 500 }),
      () => new Response('{"error":{"message":"bad key"}}', { status: 401 }),
      () => {
        throw new TypeError('fetch failed');
      },
      () => new Response('<html>not json</html>', { status: 200 }),
      () => new Response('{"choices":[]}', { status: 200 }),
    ];
    let i = 0;
    const ai = fakeOpenAI(() => replies[i++]());
    await withApp({ fetch: ai, config: { openaiApiKey: KEY } }, async (s) => {
      for (let n = 0; n < replies.length; n++) {
        const r = await s.post('/api/taunt', tauntBody({ speaker: 'kite', mission: `Mission ${n}` }));
        assert.equal(r.status, 200);
        assert.equal(r.json.source, 'canned');
        assert.ok(CANNED.kite.win.includes(r.json.line));
      }
      assert.equal(ai.calls.length, replies.length);
      // Failures are not cached: the next identical request tries again.
      replies.push(() => 'Back online.');
      const r = await s.post('/api/taunt', tauntBody({ speaker: 'kite', mission: 'Mission 0' }));
      assert.deepEqual(r.json, { line: 'Back online.', source: 'llm' });
    });
  });

  it('stops calling the API once the daily budget is spent, until the next UTC day', async () => {
    const clock = { t: Date.UTC(2026, 10, 29, 23, 0, 0) };
    // 1000 in + 1000 out at 0.6 / 2.4 USD per Mtok = 0.003 USD per call.
    const ai = fakeOpenAI('Noted.', { usage: { prompt_tokens: 1000, completion_tokens: 1000 } });
    await withApp({ fetch: ai, now: () => clock.t, config: { openaiApiKey: KEY, llmDailyBudgetUsd: 0.005 } }, async (s) => {
      const ask = async (mission) => (await s.post('/api/taunt', tauntBody({ mission }))).json.source;
      assert.equal(await ask('One'), 'llm'); // 0.003 spent
      assert.equal(await ask('Two'), 'llm'); // 0.006 spent: over budget now
      assert.equal(await ask('Three'), 'canned');
      assert.equal(await ask('Four'), 'canned');
      assert.equal(ai.calls.length, 2);
      assert.equal(await ask('One'), 'llm'); // cache hits stay free
      assert.equal(ai.calls.length, 2);

      await s.app.close(); // flush
      const ledger = JSON.parse(await readFile(path.join(s.dataDir, 'llm-ledger.json'), 'utf8'));
      const day = ledger.days['2026-11-29'];
      assert.ok(Math.abs(day.usd - 0.006) < 1e-9);
      assert.equal(day.calls, 2);
      assert.equal(day.inputTokens, 2000);
      assert.equal(day.outputTokens, 2000);
      assert.deepEqual((await readdir(s.dataDir)).filter((n) => n.endsWith('.tmp')), []);

      clock.t += 2 * 60 * 60 * 1000; // past midnight UTC
      assert.equal(await ask('Three'), 'llm');
      assert.equal(ai.calls.length, 3);
    });
  });

  it('reads an existing ledger at startup (budget survives restarts)', async () => {
    const clock = { t: Date.UTC(2026, 10, 29, 10, 0, 0) };
    const ai = fakeOpenAI('Noted.', { usage: { input_tokens: 1000, output_tokens: 1000 } });
    await withApp({ fetch: ai, now: () => clock.t, config: { openaiApiKey: KEY, llmDailyBudgetUsd: 0.002 } }, async (s) => {
      assert.equal((await s.post('/api/taunt', tauntBody())).json.source, 'llm');
      await s.app.close();
      const { createApp } = await import('../app.mjs');
      const { createTauntService } = await import('../taunt.mjs');
      const { Ledger } = await import('../ledger.mjs');
      const ledger = new Ledger({ file: path.join(s.dataDir, 'llm-ledger.json'), now: () => clock.t });
      assert.ok(Math.abs(ledger.spentToday() - 0.003) < 1e-9);
      const service = createTauntService({ config: createApp({ config: s.app.config, logger: { warn() {}, error() {} } }).config, fetch: ai, now: () => clock.t, ledger, logger: { warn() {} } });
      const r = await service.respond(validateTaunt(tauntBody({ mission: 'Other' })), '198.51.100.1');
      assert.equal(r.source, 'canned');
      assert.equal(ai.calls.length, 1);
    });
  });

  it('charges a worst-case estimate when the API reports no usage', async () => {
    const ai = fakeOpenAI('Noted.', { usage: null });
    await withApp({ fetch: ai, config: { openaiApiKey: KEY } }, async (s) => {
      await s.post('/api/taunt', tauntBody());
      await s.app.close();
      const ledger = JSON.parse(await readFile(path.join(s.dataDir, 'llm-ledger.json'), 'utf8'));
      const [day] = Object.values(ledger.days);
      assert.equal(day.outputTokens, 400);
      assert.ok(day.usd > 0);
    });
  });

  it('reuses a cached line for the same and for near-identical games', async () => {
    const ai = fakeOpenAI('Cached wisdom.');
    await withApp({ fetch: ai, config: { openaiApiKey: KEY } }, async (s) => {
      const first = await s.post('/api/taunt', tauntBody());
      const same = await s.post('/api/taunt', tauntBody());
      // 13 triangles instead of 14, 20 seconds longer, different key order / title case.
      const near = await s.post('/api/taunt', tauntBody({ mission: 'THRESHOLD' }, { seconds: 320, towers: { triangle: 13, square: 0, circle: 1 } }));
      for (const r of [first, same, near]) assert.deepEqual(r.json, { line: 'Cached wisdom.', source: 'llm' });
      assert.equal(ai.calls.length, 1);

      // A different speaker, stage or outcome is a different line.
      await s.post('/api/taunt', tauntBody({ speaker: 'kite' }));
      await s.post('/api/taunt', tauntBody({ stage: 5 }));
      await s.post('/api/taunt', tauntBody({ outcome: 'loss' }));
      await s.post('/api/taunt', tauntBody({}, { livesLost: 9 }));
      assert.equal(ai.calls.length, 5);
    });
  });

  it('keeps the cache bounded (LRU)', async () => {
    const ai = fakeOpenAI('Line.');
    await withApp({ fetch: ai, config: { openaiApiKey: KEY, tauntCacheSize: 2, tauntRateMax: 100 } }, async (s) => {
      for (const mission of ['A', 'B', 'C', 'A']) await s.post('/api/taunt', tauntBody({ mission }));
      assert.equal(ai.calls.length, 4); // "A" was evicted by "C"
      await s.post('/api/taunt', tauntBody({ mission: 'C' }));
      assert.equal(ai.calls.length, 4);
    });
  });

  it('rate-limits per IP with canned lines, not errors', async () => {
    const clock = { t: 1_800_000_000_000 };
    const ai = fakeOpenAI('Fresh line.');
    await withApp({ fetch: ai, now: () => clock.t, config: { openaiApiKey: KEY } }, async (s) => {
      for (let n = 0; n < 12; n++) {
        const r = await s.post('/api/taunt', tauntBody({ mission: `M ${n}` }));
        assert.equal(r.json.source, 'llm');
      }
      const over = await s.post('/api/taunt', tauntBody({ mission: 'M 12' }));
      assert.equal(over.status, 200);
      assert.equal(over.json.source, 'canned');
      assert.equal(ai.calls.length, 12);

      // Another client behind the (loopback) proxy has its own allowance.
      const other = await s.post('/api/taunt', tauntBody({ mission: 'M 13' }), { 'X-Forwarded-For': '203.0.113.7, 10.1.2.3' });
      assert.equal(other.json.source, 'llm');

      clock.t += 10 * 60 * 1000 + 1;
      const later = await s.post('/api/taunt', tauntBody({ mission: 'M 14' }));
      assert.equal(later.json.source, 'llm');
    });
  });

  it('allows at most 2 LLM calls in flight and shares identical requests', async () => {
    /** @type {(() => void)[]} */
    const release = [];
    const ai = fakeOpenAI(async () => {
      await new Promise((resolve) => release.push(resolve));
      return 'Slow line.';
    });
    await withApp({ fetch: ai, config: { openaiApiKey: KEY } }, async (s) => {
      const a = s.post('/api/taunt', tauntBody({ mission: 'A' }));
      const a2 = s.post('/api/taunt', tauntBody({ mission: 'A' }));
      const b = s.post('/api/taunt', tauntBody({ mission: 'B' }));
      while (release.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
      const c = await s.post('/api/taunt', tauntBody({ mission: 'C' }));
      assert.equal(c.json.source, 'canned');
      release.forEach((r) => r());
      for (const r of await Promise.all([a, a2, b])) assert.deepEqual(r.json, { line: 'Slow line.', source: 'llm' });
      assert.equal(ai.calls.length, 2);
      // Slots are free again.
      const d = s.post('/api/taunt', tauntBody({ mission: 'D' }));
      while (release.length < 3) await new Promise((resolve) => setTimeout(resolve, 5));
      release[2]();
      assert.equal((await d).json.source, 'llm');
    });
  });

  it('never leaks the API key or the request body', async () => {
    const logs = [];
    const { createApp } = await import('../app.mjs');
    const ai = fakeOpenAI(() => new Response('{"error":"nope"}', { status: 500 }));
    await withApp({ fetch: ai, config: { openaiApiKey: KEY } }, async (s) => {
      const logger = { warn: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')) };
      const app = createApp({ config: s.app.config, fetch: ai, logger });
      const http = await import('node:http');
      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/taunt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tauntBody({ mission: 'Leaky Mission' })),
      });
      const text = await res.text();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      assert.equal(res.status, 200);
      assert.ok(!text.includes(KEY));
      assert.ok(logs.length > 0);
      for (const l of logs) {
        assert.ok(!l.includes(KEY));
        assert.ok(!l.includes('Leaky Mission'));
      }
    });
  });

  it('builds stable keys', () => {
    const a = validateTaunt(tauntBody());
    const b = validateTaunt(tauntBody({}, { seconds: 301 }));
    const c = validateTaunt(tauntBody({ speaker: 'orin' }));
    assert.equal(requestKey(a), requestKey(b));
    assert.notEqual(requestKey(a), requestKey(c));
    assert.match(requestKey(a), /^[0-9a-f]{64}$/);
  });
});
