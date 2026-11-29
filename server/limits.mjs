// Bounded in-memory primitives: sliding-window rate limiter and LRU cache.

/** Sliding-window rate limiter keyed by string (e.g. client IP). Memory is bounded. */
export class RateLimiter {
  /**
   * @param {{ max: number, windowMs: number, now?: () => number, maxKeys?: number }} opts
   */
  constructor({ max, windowMs, now = Date.now, maxKeys = 10000 }) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
    this.maxKeys = maxKeys;
    /** @type {Map<string, number[]>} timestamps of accepted hits, oldest first */
    this.hits = new Map();
    this.lastPrune = now();
  }

  /**
   * Record a hit if allowed.
   * @param {string} key
   * @returns {{ allowed: boolean, retryAfterSec: number }}
   */
  take(key) {
    const t = this.now();
    this.#maybePrune(t);
    const cutoff = t - this.windowMs;
    let list = this.hits.get(key);
    if (list) {
      while (list.length && list[0] <= cutoff) list.shift();
      this.hits.delete(key); // re-insert below: keeps Map order = recency
    } else {
      list = [];
    }
    let allowed = false;
    if (list.length < this.max) {
      list.push(t);
      allowed = true;
    }
    if (list.length) this.hits.set(key, list);
    const retryAfterSec = allowed || !list.length ? 0 : Math.max(1, Math.ceil((list[0] + this.windowMs - t) / 1000));
    return { allowed, retryAfterSec };
  }

  /** @param {number} t */
  #maybePrune(t) {
    if (this.hits.size < this.maxKeys && t - this.lastPrune < this.windowMs) return;
    this.lastPrune = t;
    const cutoff = t - this.windowMs;
    for (const [key, list] of this.hits) {
      if (!list.length || list[list.length - 1] <= cutoff) this.hits.delete(key);
    }
    // Still full of live keys: drop the least recently seen ones.
    while (this.hits.size >= this.maxKeys) {
      this.hits.delete(this.hits.keys().next().value);
    }
  }

  get size() {
    return this.hits.size;
  }
}

/**
 * Minimal LRU cache on top of Map insertion order.
 * @template V
 */
export class LruCache {
  /** @param {number} capacity */
  constructor(capacity) {
    this.capacity = Math.max(1, capacity);
    /** @type {Map<string, V>} */
    this.map = new Map();
  }

  /** @param {string} key @returns {V | undefined} */
  get(key) {
    if (!this.map.has(key)) return undefined;
    const value = /** @type {V} */ (this.map.get(key));
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  /** @param {string} key @param {V} value */
  set(key, value) {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.capacity) this.map.delete(this.map.keys().next().value);
  }

  get size() {
    return this.map.size;
  }
}
