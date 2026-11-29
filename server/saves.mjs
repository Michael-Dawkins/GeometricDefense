// Save store: one JSON file per client-generated secret id.
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { HttpError } from './http.mjs';

export const SAVE_ID = /^[0-9a-f]{32}$/;
const SAVE_FILE = /^[0-9a-f]{32}\.json$/;

/**
 * @param {{ dir: string, maxSaves: number, now?: () => number }} opts
 */
export function createSaveStore({ dir, maxSaves, now = Date.now }) {
  /** @type {Promise<void> | null} */
  let ready = null;
  let count = 0;
  /** Serialises writes so the file count stays exact. */
  let queue = Promise.resolve();

  function init() {
    if (!ready) {
      ready = (async () => {
        await fsp.mkdir(dir, { recursive: true });
        const names = await fsp.readdir(dir);
        count = names.filter((n) => SAVE_FILE.test(n)).length;
        // Leftovers of writes interrupted by a crash.
        await Promise.all(names.filter((n) => n.endsWith('.tmp')).map((n) => fsp.rm(path.join(dir, n), { force: true })));
      })().catch((err) => {
        ready = null;
        throw err;
      });
    }
    return ready;
  }

  const fileOf = (/** @type {string} */ id) => path.join(dir, `${id}.json`);

  return {
    /**
     * @param {string} id must already match SAVE_ID
     * @returns {Promise<Buffer | null>}
     */
    async get(id) {
      try {
        return await fsp.readFile(fileOf(id));
      } catch (err) {
        if (err && err.code === 'ENOENT') return null;
        throw err;
      }
    },

    /**
     * Atomically store `body` (already validated JSON) under `id`.
     * @param {string} id must already match SAVE_ID
     * @param {Buffer} body
     * @returns {Promise<{ ok: true, updated: string }>}
     */
    put(id, body) {
      const run = async () => {
        await init();
        const file = fileOf(id);
        const exists = await fsp.access(file).then(() => true, () => false);
        if (!exists && count >= maxSaves) throw new HttpError(507, 'save storage is full');
        const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
        try {
          await fsp.writeFile(tmp, body);
          await fsp.rename(tmp, file);
        } catch (err) {
          await fsp.rm(tmp, { force: true }).catch(() => {});
          throw err;
        }
        if (!exists) count += 1;
        return { ok: /** @type {true} */ (true), updated: new Date(now()).toISOString() };
      };
      const result = queue.then(run);
      queue = result.then(() => {}, () => {});
      return result;
    },
  };
}
