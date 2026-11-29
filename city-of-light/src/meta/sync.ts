import type { Profile } from './profile';
import type { SaveStore } from './save';

const ID_KEY = 'sync-id';
const DELAY = 2500;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

function newId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function validCode(code: string): boolean {
  return /^[0-9a-f]{32}$/.test(code);
}

/**
 * Keeps a copy of the progress on the game's server, under a secret code kept
 * in the browser. Entering that code on another device brings the progress over.
 * Everything still works when the server is not there (the copy is just skipped).
 */
export class ServerSync {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = '';

  constructor(
    private readonly profile: Profile,
    private readonly store: SaveStore,
    private readonly fetcher: Fetch = (input, init) => fetch(input, init),
    private readonly base = './api/save/',
  ) {}

  /** The code of this device's save. */
  get code(): string {
    let id = this.store.get(ID_KEY);
    if (!id || !validCode(id)) {
      id = newId();
      this.store.set(ID_KEY, id);
    }
    return id;
  }

  /** Starts copying every change to the server, and restores the copy when this browser has no progress yet. */
  async start(): Promise<void> {
    if (!this.profile.started) await this.pull(this.code);
    this.profile.onChange(() => this.schedule());
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.push(), DELAY);
  }

  async push(): Promise<boolean> {
    const body = this.profile.export();
    if (body === this.last) return true;
    try {
      const response = await this.fetcher(this.base + this.code, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
      if (response.ok) this.last = body;
      return response.ok;
    } catch {
      return false;
    }
  }

  private async pull(code: string): Promise<boolean> {
    try {
      const response = await this.fetcher(this.base + code);
      if (!response.ok) return false;
      return this.profile.import(await response.text());
    } catch {
      return false;
    }
  }

  /** Adopts the save of another device. Returns false when the code is unknown. */
  async adopt(code: string): Promise<boolean> {
    const clean = code.trim().toLowerCase();
    if (!validCode(clean) || !(await this.pull(clean))) return false;
    this.store.set(ID_KEY, clean);
    this.last = this.profile.export();
    return true;
  }
}
