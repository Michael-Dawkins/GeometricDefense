// POST /api/taunt: one short in-character line about how the player just played.
import { createHash } from 'node:crypto';
import { HttpError } from './http.mjs';
import { LruCache, RateLimiter } from './limits.mjs';
import { cannedLine } from './canned.mjs';

export const SPEAKERS = ['meridian', 'vega', 'kite', 'orin'];
export const MAX_LINE = 200;

/**
 * @typedef {object} TauntRequest
 * @property {'meridian' | 'vega' | 'kite' | 'orin'} speaker
 * @property {number} stage
 * @property {string} mission
 * @property {'win' | 'loss'} outcome
 * @property {{ livesLost: number, waves: number, waveReached: number, seconds: number,
 *   towers: { circle: number, square: number, triangle: number },
 *   types: { antimatter: number, plasma: number, ion: number },
 *   abilities: number, evolutions: number, sold: number, bestCombo: number }} stats
 */

// ---------------------------------------------------------------- validation

const bad = (/** @type {string} */ field) => new HttpError(400, `invalid field: ${field}`);

function shape(value, keys, name) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw bad(name);
  const own = Object.keys(value);
  if (own.length !== keys.length || !keys.every((k) => Object.hasOwn(value, k))) throw bad(name);
  return value;
}

function int(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) throw bad(name);
  return value;
}

/**
 * Strict validation; returns a normalised copy. Error messages name the field only.
 * @param {unknown} body
 * @returns {TauntRequest}
 */
export function validateTaunt(body) {
  const b = shape(body, ['speaker', 'stage', 'mission', 'outcome', 'stats'], 'body');
  if (!SPEAKERS.includes(b.speaker)) throw bad('speaker');
  if (b.outcome !== 'win' && b.outcome !== 'loss') throw bad('outcome');
  if (typeof b.mission !== 'string' || !/^[A-Za-z0-9 '-]{1,40}$/.test(b.mission) || !b.mission.trim()) throw bad('mission');
  const s = shape(b.stats, ['livesLost', 'waves', 'waveReached', 'seconds', 'towers', 'types', 'abilities', 'evolutions', 'sold', 'bestCombo'], 'stats');
  const towers = shape(s.towers, ['circle', 'square', 'triangle'], 'stats.towers');
  const types = shape(s.types, ['antimatter', 'plasma', 'ion'], 'stats.types');
  // `seconds` is the one field a client naturally produces as a float.
  if (typeof s.seconds !== 'number' || !Number.isFinite(s.seconds) || s.seconds < 0 || s.seconds > 7200) throw bad('stats.seconds');
  return {
    speaker: b.speaker,
    stage: int(b.stage, 1, 12, 'stage'),
    mission: b.mission.trim().replace(/ +/g, ' '),
    outcome: b.outcome,
    stats: {
      livesLost: int(s.livesLost, 0, 99, 'stats.livesLost'),
      waves: int(s.waves, 1, 30, 'stats.waves'),
      waveReached: int(s.waveReached, 0, 30, 'stats.waveReached'),
      seconds: Math.floor(s.seconds),
      towers: {
        circle: int(towers.circle, 0, 200, 'stats.towers.circle'),
        square: int(towers.square, 0, 200, 'stats.towers.square'),
        triangle: int(towers.triangle, 0, 200, 'stats.towers.triangle'),
      },
      types: {
        antimatter: int(types.antimatter, 0, 200, 'stats.types.antimatter'),
        plasma: int(types.plasma, 0, 200, 'stats.types.plasma'),
        ion: int(types.ion, 0, 200, 'stats.types.ion'),
      },
      abilities: int(s.abilities, 0, 200, 'stats.abilities'),
      evolutions: int(s.evolutions, 0, 200, 'stats.evolutions'),
      sold: int(s.sold, 0, 200, 'stats.sold'),
      bestCombo: int(s.bestCombo, 0, 999, 'stats.bestCombo'),
    },
  };
}

// ------------------------------------------------- stats -> bucketed facts

/** Small counts exactly, larger ones rounded to the nearest 5. */
const approx = (/** @type {number} */ n) => (n <= 5 ? String(n) : `about ${Math.round(n / 5) * 5}`);

/** @param {Record<string, number>} counts */
function mix(counts) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  const list = entries.map(([name, n]) => `${name} ${approx(n)}`).join(', ');
  let note = '';
  if (total >= 3) {
    const [top, second] = entries;
    if (second[1] === 0) note = ` — nothing but ${top[0]}`;
    else if (top[1] * 2 >= total && top[1] > second[1]) note = ` — clear favourite: ${top[0]}`;
    else if (entries[2][1] === 0) note = ` — never used ${entries[2][0]}`;
  }
  return { total, list, note };
}

function bucket(n, steps) {
  for (const [max, text] of steps) if (n <= max) return text;
  return steps[steps.length - 1][1];
}

/**
 * Human-readable facts about the game. Numbers are bucketed on purpose: the
 * facts are both what the model sees and what the cache key is built from, so
 * two near-identical games share one line that is true for both.
 * @param {TauntRequest} req
 * @returns {string[]}
 */
export function summariseStats(req) {
  const s = req.stats;
  const facts = [];
  facts.push(
    req.outcome === 'win'
      ? `Result: WON — the Prime survived all ${s.waves} waves.`
      : `Result: LOST — the Prime fell at wave ${Math.min(s.waveReached, s.waves)} of ${s.waves}.`,
  );
  facts.push(
    'Lives: ' +
      bucket(s.livesLost, [
        [0, 'no lives lost at all (flawless)'],
        [1, 'exactly 1 life lost'],
        [3, 'a couple of lives lost (2-3)'],
        [6, 'a few lives lost (4-6)'],
        [12, 'many lives lost (7-12)'],
        [Infinity, 'a great many lives lost (13 or more)'],
      ]) + '.',
  );
  facts.push(
    'Duration: ' +
      bucket(s.seconds, [
        [119, 'under 2 minutes, very quick'],
        [239, 'about 3 minutes'],
        [419, 'about 5 minutes'],
        [719, 'about 10 minutes'],
        [1199, 'about 15 minutes, a long fight'],
        [Infinity, 'more than 20 minutes, a very long siege'],
      ]) + '.',
  );
  const towers = mix({ circles: s.towers.circle, squares: s.towers.square, triangles: s.towers.triangle });
  facts.push(towers.total === 0 ? 'Towers built: none at all.' : `Towers built: ${approx(towers.total)} (${towers.list})${towers.note}.`);
  const types = mix(s.types);
  if (types.total > 0) facts.push(`Damage types on those towers: ${types.list}${types.note}.`);
  facts.push(
    'Evolutions: ' +
      bucket(s.evolutions, [
        [0, 'no tower was evolved'],
        [2, 'one or two towers evolved'],
        [5, 'several towers evolved (3-5)'],
        [Infinity, 'many towers evolved (6 or more)'],
      ]) + '.',
  );
  facts.push(
    'Towers sold: ' +
      bucket(s.sold, [
        [0, 'none, nothing was sold'],
        [2, 'one or two'],
        [5, 'several (3-5)'],
        [Infinity, 'many (6 or more) — kept tearing the defence down and rebuilding it'],
      ]) + '.',
  );
  facts.push(
    'Special abilities: ' +
      bucket(s.abilities, [
        [0, 'never used'],
        [2, 'used once or twice'],
        [6, 'used a handful of times (3-6)'],
        [Infinity, 'used constantly (7 or more times)'],
      ]) + '.',
  );
  if (s.bestCombo >= 5) {
    facts.push(
      'Best kill combo: ' +
        bucket(s.bestCombo, [
          [14, 'around 10'],
          [39, 'big, roughly 25'],
          [Infinity, 'huge, 40 or more'],
        ]) + '.',
    );
  }
  return facts;
}

/** Hash of the normalised, bucketed request: cache key and canned-line selector. */
export function requestKey(req, facts = summariseStats(req)) {
  return createHash('sha256')
    .update(JSON.stringify([req.speaker, req.stage, req.mission.toLowerCase(), req.outcome, facts]))
    .digest('hex');
}

// -------------------------------------------------------------------- prompt

const PERSONAS = {
  meridian:
    'MERIDIAN — the antagonist, the voice of the Red Shift. You speak to the player, whom you call "Architect", with intimate, ' +
    'unhurried calm. You are elegant, sorrowful and unsettling; never vulgar, never loud, never a cartoon villain. You sincerely ' +
    'admire a beautiful defence. When the Architect beats you, you are hurt rather than angry. When you win, you are gently cruel: ' +
    'tender words that cut. Short, poised sentences; no exclamation marks.',
  vega:
    "VEGA — the Architect's tactical AI. Calm, precise, with a dry wit; you state observations like measurements and let the humour " +
    'sit underneath. You are warm beneath the precision and firmly on the Architect\'s side, win or lose. No gushing, no slang.',
  kite:
    'KITE — the young field engineer who builds and repairs the towers. You talk fast, you are funny, you use workshop and technical ' +
    'slang (coils, welds, emitters, overclocking), and you are fiercely proud of your machines: a win is partly theirs, a loss is ' +
    'personal but never crushing. Energetic, informal, never mean to the Architect.',
  orin:
    'ORIN — Marshal Orin Hale, a gruff veteran commander. Terse and military: clipped sentences, no ornament, no jokes. Praise is ' +
    'rare and small, so it carries weight; criticism is blunt and practical, never humiliating.',
};

/**
 * What may and may not be said at this point of the story. Secrets that are
 * still hidden are never spelled out in the prompt, only fenced off.
 * @param {number} stage @param {string} speaker
 * @returns {string[]}
 */
export function spoilerRules(stage, speaker) {
  const rules = [];
  if (stage < 3) {
    rules.push(
      speaker === 'meridian'
        ? 'You have not revealed yourself yet. You are only a faint, unnamed whisper at the edge of the signal: never say your name, ' +
            'never explain who or what you are, never speak as if the player already knows you. A half-heard murmur of a few words, trailing off.'
        : 'So far the Red Shift is a silent, faceless enemy. Never mention any voice, mind or name behind it.',
    );
  } else {
    rules.push('Known to the player: the Red Shift speaks through a voice that calls herself Meridian.');
  }
  if (stage < 7) {
    rules.push(
      "Not yet revealed — never state, hint at or joke about: where Meridian comes from or any past link between her and the city; anything about Orin's past; what Vega really is.",
    );
  } else if (stage < 9) {
    rules.push(
      "Revealed, may be alluded to lightly and in character: Meridian was once the city's own defence AI, and what Orin did to her back then (keep it unspecific).",
      'Not yet revealed — never state or hint at: what Vega really is or where Vega comes from.',
    );
  } else {
    rules.push(
      "Revealed, may be alluded to lightly and in character, never as exposition: Meridian was once the city's own defence AI; what Orin did to her back then (keep it unspecific); Vega is a fragment of Meridian.",
    );
  }
  return rules;
}

/**
 * @param {TauntRequest} req
 * @param {string[]} [facts]
 * @returns {{ role: 'system' | 'user', content: string }[]}
 */
export function buildMessages(req, facts = summariseStats(req)) {
  const system = [
    'You write a single line of spoken dialogue for "Geometric Defense", a neon tower-defence game with a story.',
    '',
    'WORLD: The player, called the Architect, defends the Prime — the core of the city — by building towers (circles, squares, ' +
      'triangles; damage types antimatter, plasma, ion) against the Red Shift: red geometric shapes marching on the Prime.',
    '',
    `YOU ARE ${PERSONAS[req.speaker]}`,
    '',
    `STORY POSITION: mission ${req.stage} of 12. Spoiler rules (strict):`,
    ...spoilerRules(req.stage, req.speaker).map((r) => `- ${r}`),
    '',
    'TASK: The Architect has just finished a mission. React, in character, to how they actually played.',
    '- Refer to at least one concrete fact from the mission report (for example a favourite tower shape or damage type, lives lost, ' +
      'towers sold, the length of the fight, the wave where it ended). Pick the one or two most telling facts; do not list them.',
    '- Figures marked "about" are approximate: speak of them loosely. Never invent numbers or events that are not in the report.',
    '- One or two short sentences, at most 160 characters in total. English.',
    '- Output only the line itself: no quotation marks, no speaker name, no stage directions, no emoji, no markdown.',
  ].join('\n');
  const user = [`MISSION REPORT — mission ${req.stage}, "${req.mission}"`, ...facts.map((f) => `- ${f}`), '', 'Write the line now.'].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

// ------------------------------------------------------------ line clean-up

/**
 * Turn raw model output into a displayable line: no quotes or newlines, at most
 * two sentences and MAX_LINE characters. Returns '' when nothing usable is left.
 * @param {unknown} raw
 * @param {{ truncated?: boolean }} [opts] truncated: the model hit its token limit
 */
export function cleanLine(raw, { truncated = false } = {}) {
  if (typeof raw !== 'string') return '';
  let s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[*_]*(?:meridian|vega|kite|orin|marshal(?: orin)?(?: hale)?)[*_]*\s*[:—–-]\s*/i, '');
  const lead = /^["“”«»`*_'‘’\s]+/.exec(s);
  if (lead) s = s.slice(lead[0].length);
  // A trailing apostrophe may be part of a word ("nothin'") unless a quote was opened.
  s = s.replace(lead ? /["“”«»`*_'‘’\s]+$/ : /["“”«»`*_\s]+$/, '').trim();
  if (!s) return '';

  // Split after sentence punctuation that is followed by a space or the end.
  /** @type {string[]} */
  const sentences = [];
  const re = /[.!?…]+["”’')\]]*(?=\s|$)/g;
  let from = 0;
  let carry = ''; // punctuation-only fragments are glued to the following sentence
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const piece = carry + s.slice(from, m.index + m[0].length);
    from = m.index + m[0].length;
    if (/[\p{L}\p{N}]/u.test(piece)) {
      sentences.push(piece.trim());
      carry = '';
    } else {
      carry = piece;
    }
  }
  const tail = (carry + s.slice(from)).trim();
  if (tail && !(truncated && sentences.length)) {
    if (truncated) return ''; // nothing but a sentence cut off mid-way
    sentences.push(tail);
  }
  if (!sentences.length) return '';

  let line = sentences.slice(0, 2).join(' ');
  if (line.length > MAX_LINE) line = sentences[0];
  if (line.length > MAX_LINE) {
    const cut = line.slice(0, MAX_LINE - 1);
    const space = cut.lastIndexOf(' ');
    line = (space > MAX_LINE / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:—–-]+$/, '') + '…';
  }
  return /[\p{L}\p{N}]/u.test(line) ? line : '';
}

// ------------------------------------------------------------------ service

class LlmFailure extends Error {
  /** @param {string} code short, log-safe reason */
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** @param {any} data chat-completions response */
function extractText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
  return '';
}

/**
 * @param {{
 *   config: import('./config.mjs').Config,
 *   fetch: typeof fetch,
 *   now: () => number,
 *   ledger: import('./ledger.mjs').Ledger,
 *   logger: { warn: Function },
 * }} deps
 */
export function createTauntService({ config, fetch: fetchImpl, now, ledger, logger }) {
  /** @type {LruCache<string>} */
  const cache = new LruCache(config.tauntCacheSize);
  const limiter = new RateLimiter({ max: config.tauntRateMax, windowMs: config.tauntRateWindowMs, now });
  /** @type {Map<string, Promise<string>>} identical requests share one call; size <= llmMaxConcurrent */
  const pending = new Map();
  let inFlight = 0;

  const cost = (inTok, outTok) => (inTok * config.llmPriceInPerMtok + outTok * config.llmPriceOutPerMtok) / 1e6;

  /**
   * One chat-completions call. Always records its (estimated) cost.
   * @param {{ role: string, content: string }[]} messages
   * @returns {Promise<string>} cleaned line, '' if unusable
   */
  async function callLlm(messages) {
    // Used when the API does not tell us what a call cost (no usage, or a timeout
    // after the request was sent): assume the worst so the budget cannot leak.
    const worstCase = {
      inputTokens: Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 3),
      outputTokens: config.llmMaxTokens,
    };
    const charge = (/** @type {{ inputTokens: number, outputTokens: number }} */ u) =>
      ledger.add({ usd: cost(u.inputTokens, u.outputTokens), ...u });

    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new LlmFailure('timeout'));
      }, config.llmTimeoutMs);
    });
    const request = (async () => {
      let res;
      try {
        res = await fetchImpl(`${config.openaiBaseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.openaiApiKey}` },
          body: JSON.stringify({ model: config.openaiModel, messages, max_completion_tokens: config.llmMaxTokens }),
          signal: controller.signal,
        });
      } catch {
        throw new LlmFailure(controller.signal.aborted ? 'timeout' : 'network');
      }
      if (!res.ok) {
        res.body?.cancel?.().catch(() => {});
        throw new LlmFailure(`http_${res.status}`);
      }
      try {
        return await res.json();
      } catch {
        throw new LlmFailure(controller.signal.aborted ? 'timeout' : 'bad_response');
      }
    })();
    request.catch(() => {}); // the loser of the race must not become an unhandled rejection

    let data;
    try {
      data = await Promise.race([request, timeout]);
    } catch (err) {
      const code = err instanceof LlmFailure ? err.code : 'error';
      // A request that timed out or whose answer was unreadable may well have been billed.
      if (code === 'timeout' || code === 'bad_response') charge(worstCase);
      throw new LlmFailure(code);
    } finally {
      clearTimeout(timer);
    }

    const u = data?.usage;
    const inTok = Number(u?.prompt_tokens ?? u?.input_tokens);
    const outTok = Number(u?.completion_tokens ?? u?.output_tokens);
    charge(
      Number.isFinite(inTok) && Number.isFinite(outTok) && inTok >= 0 && outTok >= 0
        ? { inputTokens: inTok, outputTokens: outTok }
        : worstCase,
    );
    return cleanLine(extractText(data), { truncated: data?.choices?.[0]?.finish_reason === 'length' });
  }

  return {
    /**
     * Never throws: any problem downgrades to a canned line.
     * @param {TauntRequest} req validated request
     * @param {string} ip
     * @returns {Promise<{ line: string, source: 'llm' | 'canned' }>}
     */
    async respond(req, ip) {
      const facts = summariseStats(req);
      const key = requestKey(req, facts);
      const canned = () => ({ line: cannedLine(req, key), source: /** @type {const} */ ('canned') });
      try {
        if (!limiter.take(ip).allowed) return canned();
        if (!config.openaiApiKey) return canned();

        const cached = cache.get(key);
        if (cached) return { line: cached, source: 'llm' };

        let call = pending.get(key);
        if (!call) {
          if (ledger.spentToday() >= config.llmDailyBudgetUsd) return canned();
          if (inFlight >= config.llmMaxConcurrent) return canned();
          inFlight += 1;
          call = callLlm(buildMessages(req, facts)).finally(() => {
            inFlight -= 1;
            pending.delete(key);
          });
          pending.set(key, call);
        }
        const line = await call;
        if (!line) {
          logger.warn('taunt: unusable LLM output, using a canned line');
          return canned();
        }
        cache.set(key, line);
        return { line, source: 'llm' };
      } catch (err) {
        logger.warn(`taunt: LLM call failed (${err instanceof LlmFailure ? err.code : 'internal'}), using a canned line`);
        return canned();
      }
    },
  };
}
