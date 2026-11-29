import { describe, expect, it } from 'vitest';
import { Profile } from '../src/meta/profile';
import { MemorySaveStore } from '../src/meta/save';
import { ServerSync, validCode } from '../src/meta/sync';
import { mission } from '../src/story/campaign';
import { makeGame, seeded } from './helpers';

/** A stand-in for the game server's /api/save endpoints. */
function fakeServer() {
  const saves = new Map<string, string>();
  const calls: string[] = [];
  const fetcher = async (input: string, init?: RequestInit): Promise<Response> => {
    const id = input.split('/').pop() as string;
    calls.push(`${init?.method ?? 'GET'} ${id}`);
    if (init?.method === 'PUT') {
      saves.set(id, String(init.body));
      return new Response('{"ok":true}', { status: 200 });
    }
    const body = saves.get(id);
    return body ? new Response(body, { status: 200 }) : new Response('{}', { status: 404 });
  };
  return { saves, calls, fetcher };
}

describe('progress kept on the server', () => {
  it('copies the progress under a private code, and another device can adopt it', async () => {
    const server = fakeServer();
    const storeA = new MemorySaveStore();
    const a = new Profile(storeA, seeded());
    const syncA = new ServerSync(a, storeA, server.fetcher);
    expect(validCode(syncA.code)).toBe(true);
    await syncA.start();
    a.completeMission(mission('m01'), makeGame().stats, 10, 10, 100, 900);
    expect(await syncA.push()).toBe(true);
    expect(server.saves.size).toBe(1);
    expect(await syncA.push()).toBe(true);
    expect(server.calls.filter((c) => c.startsWith('PUT')).length).toBe(1); // unchanged: not sent twice

    const storeB = new MemorySaveStore();
    const b = new Profile(storeB, seeded());
    const syncB = new ServerSync(b, storeB, server.fetcher);
    await syncB.start();
    expect(b.progress).toBe(0);
    expect(await syncB.adopt('not-a-code')).toBe(false);
    expect(await syncB.adopt('0'.repeat(32))).toBe(false);
    expect(await syncB.adopt(` ${syncA.code.toUpperCase()} `)).toBe(true);
    expect(b.progress).toBe(1);
    expect(syncB.code).toBe(syncA.code);
  });

  it('restores the copy in a browser that lost its progress, and survives a missing server', async () => {
    const server = fakeServer();
    const store = new MemorySaveStore();
    const first = new Profile(store, seeded());
    const sync = new ServerSync(first, store, server.fetcher);
    first.completeMission(mission('m01'), makeGame().stats, 10, 10, 100, 900);
    await sync.push();
    store.remove('profile-v3'); // the browser data was cleared, the code survived
    const again = new Profile(store, seeded());
    await new ServerSync(again, store, server.fetcher).start();
    expect(again.progress).toBe(1);

    const offline = new ServerSync(again, store, () => Promise.reject(new Error('offline')));
    again.updateSettings({ music: 0.1 });
    expect(await offline.push()).toBe(false);
    expect(again.import('{"nonsense":true}')).toBe(false);
  });
});
