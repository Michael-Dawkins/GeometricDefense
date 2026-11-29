// Per-UTC-day ledger of estimated LLM spend, persisted with atomic writes.
import { readFileSync, promises as fsp } from 'node:fs';
import { randomBytes } from 'node:crypto';

const KEEP_DAYS = 31;

/**
 * @typedef {{ usd: number, calls: number, inputTokens: number, outputTokens: number }} DayEntry
 */

export class Ledger {
  /**
   * @param {{ file: string, now?: () => number, logger?: { warn: Function } }} opts
   */
  constructor({ file, now = Date.now, logger }) {
    this.file = file;
    this.now = now;
    this.logger = logger;
    /** @type {Record<string, DayEntry>} */
    this.days = {};
    this.writing = Promise.resolve();
    this.dirty = false;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      if (parsed && typeof parsed.days === 'object' && parsed.days) {
        for (const [day, e] of Object.entries(parsed.days)) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(day) && e && Number.isFinite(e.usd)) {
            this.days[day] = {
              usd: Math.max(0, e.usd),
              calls: Number(e.calls) || 0,
              inputTokens: Number(e.inputTokens) || 0,
              outputTokens: Number(e.outputTokens) || 0,
            };
          }
        }
      }
    } catch (err) {
      if (err && err.code !== 'ENOENT') logger?.warn('ledger: unreadable file, starting from zero');
    }
  }

  /** Current UTC day, e.g. "2026-11-29". */
  today() {
    return new Date(this.now()).toISOString().slice(0, 10);
  }

  /** Estimated USD spent today (UTC). */
  spentToday() {
    return this.days[this.today()]?.usd ?? 0;
  }

  /**
   * @param {{ usd: number, inputTokens: number, outputTokens: number }} charge
   */
  add({ usd, inputTokens, outputTokens }) {
    const day = this.today();
    const e = (this.days[day] ??= { usd: 0, calls: 0, inputTokens: 0, outputTokens: 0 });
    e.usd += usd;
    e.calls += 1;
    e.inputTokens += inputTokens;
    e.outputTokens += outputTokens;
    const keys = Object.keys(this.days).sort();
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete this.days[old];
    this.#schedule();
  }

  #schedule() {
    if (this.dirty) return; // a write is already queued and will pick up the latest state
    this.dirty = true;
    this.writing = this.writing.then(async () => {
      this.dirty = false;
      const tmp = `${this.file}.${randomBytes(6).toString('hex')}.tmp`;
      try {
        await fsp.writeFile(tmp, JSON.stringify({ days: this.days }, null, 2) + '\n');
        await fsp.rename(tmp, this.file);
      } catch {
        this.logger?.warn('ledger: could not persist');
        await fsp.rm(tmp, { force: true }).catch(() => {});
      }
    });
  }

  /** Resolves once every pending write has reached the disk. */
  flush() {
    return this.writing;
  }
}
