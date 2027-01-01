import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { indexedDBStore } from '../src/airlocks/store.ts';
import type {
  IdbDatabase,
  IdbHost,
  IdbObjectStore,
  IdbRequest,
  IdbTransaction,
} from '../src/airlocks/store.ts';
import type { BoardComment, CommentStore, StoredBoard } from '../src/index.ts';
import { textOrder } from '../src/model/order.ts';

const NOW = Date.parse('2026-12-21T18:52:00Z');
const MINUTE_MS = 60_000;
const SAVES = 5;
const NOTHING: StoredBoard = { comments: [], lastFullAt: undefined, lastOkAt: undefined };

type Listener = () => void;
type Disk = Map<string, Map<string, unknown>>;

class Emitter {
  readonly #listeners = new Map<string, Listener[]>();
  readonly #attached: (type: string) => void;
  constructor(attached: (type: string) => void) {
    this.#attached = attached;
  }
  addEventListener(type: string, listener: Listener): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
    this.#attached(type);
  }
  emit(type: string): void {
    for (const listener of this.#listeners.get(type) ?? []) listener();
  }
}

class Request<T> extends Emitter implements IdbRequest<T> {
  result: T;
  error: unknown = undefined;
  constructor(result: T, attached: (request: Request<T>, type: string) => void) {
    super((type) => {
      attached(this, type);
    });
    this.result = result;
  }
}

function answer<T>(value: T): Request<T> {
  return new Request(value, (request, type) => {
    if (type === 'success') request.emit('success');
  });
}

class Transaction extends Emitter implements IdbTransaction {
  error: unknown = undefined;
  readonly #disk: Disk;
  readonly #keyPaths: Map<string, string>;
  readonly #abort: boolean;
  constructor(disk: Disk, keyPaths: Map<string, string>, abort: boolean) {
    super((type) => {
      if (type === 'complete' && !this.#abort) this.emit('complete');
      if (type === 'abort' && this.#abort) {
        this.error = 'the quota is spent';
        this.emit('abort');
      }
    });
    this.#disk = disk;
    this.#keyPaths = keyPaths;
    this.#abort = abort;
  }
  objectStore(name: string): IdbObjectStore {
    const records = this.#disk.get(name) ?? new Map<string, unknown>();
    const write = (run: () => void): void => {
      if (!this.#abort) run();
    };
    return {
      clear: () => {
        write(() => {
          records.clear();
        });
      },
      put: (value, key) => {
        const path = this.#keyPaths.get(name);
        const found = path !== undefined && isRecord(value) ? value[path] : key;
        write(() => {
          records.set(String(found), value);
        });
      },
      getAll: () => answer([...records.values()]),
      get: (key) => answer(records.get(key)),
    };
  }
}

interface Rig {
  readonly host: IdbHost;
  readonly disk: Disk;
  readonly opens: () => number;
  readonly upgrades: () => number;
  readonly version: () => number | undefined;
  readonly failOpens: (count: number) => void;
  readonly abortWrites: (abort: boolean) => void;
}

function rigOf(seed?: { readonly version: number; readonly disk: Disk }): Rig {
  const disk: Disk = seed?.disk ?? new Map<string, Map<string, unknown>>();
  const keyPaths = new Map<string, string>([['comments', 'id']]);
  let version: number | undefined = seed?.version;
  let opens = 0;
  let upgrades = 0;
  let failing = 0;
  let aborting = false;
  const database: IdbDatabase = {
    objectStoreNames: { contains: (name) => disk.has(name) },
    createObjectStore: (name, options) => {
      disk.set(name, new Map());
      if (options !== undefined) keyPaths.set(name, options.keyPath);
    },
    transaction: () => new Transaction(disk, keyPaths, aborting),
  };
  const host: IdbHost = {
    indexedDB: {
      open: (_name, requested) => {
        opens += 1;
        const refused = failing > 0;
        failing -= refused ? 1 : 0;
        return new Request(database, (request, type) => {
          if (type === 'error' && refused) {
            request.error = 'the database is blocked';
            request.emit('error');
          }
          if (type !== 'success' || refused) return;
          if (version === undefined || version < requested) {
            upgrades += 1;
            request.emit('upgradeneeded');
            version = requested;
          }
          request.emit('success');
        });
      },
    },
  };
  return {
    host,
    disk,
    opens: () => opens,
    upgrades: () => upgrades,
    version: () => version,
    failOpens: (count) => {
      failing = count;
    },
    abortWrites: (abort) => {
      aborting = abort;
    },
  };
}

function storeOf(rig: Rig): CommentStore {
  const opened = indexedDBStore(rig.host);
  expect(opened.kind).toBe('ok');
  return opened.kind === 'ok'
    ? opened.value
    : {
        load: async () => await Promise.resolve(NOTHING),
        save: async () => {
          await Promise.resolve();
        },
      };
}

function make(id: number, issue: number, body: string): BoardComment {
  const at = new Date(NOW - id * MINUTE_MS).toISOString();
  return {
    id,
    issue,
    author: 'valorkin',
    createdAt: at,
    updatedAt: at,
    url: `https://github.com/better-effect/effect/issues/${String(issue)}#issuecomment-${String(id)}`,
    body,
  };
}

const C1 = make(1, 384, 'a first comment');
const C2 = make(2, 385, 'a second comment');
const C3 = make(3, 386, 'a third comment');
const TIMES = { lastFullAt: NOW - 5 * MINUTE_MS, lastOkAt: NOW - MINUTE_MS };

function oldDisk(): Disk {
  return new Map([['comments', new Map<string, unknown>([['1', C1]])]]);
}

describe('factory board IndexedDB store: unit tests generated from this BDD description: Given a small fake IndexedDB factory that counts its open calls and can fail an open or abort a write, with a disk that is empty, of an old version or of the current version, When the store loads and saves comments with the time of the last full read and the time of the last good read, Then one load and five saves open the database one time (IDB-01); a failed open answers with nothing and does not stay cached, so that the next call opens again and works, also after two failures in a row (IDB-02); the records are checked one by one and only the valid comments and numbers stay (IDB-03); a save and a load round trip the comments and the two times, a later save replaces the earlier comments, and a missing time stays missing (IDB-04); an old database with comments and no times is upgraded with its comments kept, an empty disk gets both stores, and a current database is not upgraded (IDB-05); a write that aborts is no failure of the caller and the next save works (IDB-06)', () => {
  it('rechecks author association and retains the partial-history warning across reloads', async () => {
    const store = storeOf(rigOf());
    const provenance = { login: 'valorkin', association: 'MEMBER' };
    await store.save({
      ...TIMES,
      truncated: true,
      comments: [
        { ...C1, provenance },
        { ...C2, trusted: true },
      ],
    });
    const result = await store.load();
    expect(result.truncated).toBe(true);
    expect(result.comments.at(0)?.trusted).toBe(true);
    expect(result.comments.at(1)?.trusted).toBeUndefined();
  });
  it('[IDB-01] one load and five saves call open one time, also when the calls start together (valid)', async () => {
    const rig = rigOf();
    const store = storeOf(rig);
    await store.load();
    for (let turn = 0; turn < SAVES; turn += 1) {
      await store.save({ comments: [C1], ...TIMES });
    }
    expect(rig.opens()).toBe(1);
    const together = rigOf();
    const joint = storeOf(together);
    await Promise.all([
      joint.load(),
      joint.save({ comments: [C2], ...TIMES }),
      joint.load(),
      joint.save({ comments: [C3], ...TIMES }),
    ]);
    expect(together.opens()).toBe(1);
  });

  it('[IDB-02] a failed open answers with nothing and is not cached, so the next call opens again and recovers, also after two failures in a row (exceptional)', async () => {
    const rig = rigOf(rigSeed());
    rig.failOpens(1);
    const store = storeOf(rig);
    expect(await store.load()).toStrictEqual(NOTHING);
    expect(rig.opens()).toBe(1);
    expect((await store.load()).comments).toStrictEqual([C1]);
    expect(rig.opens()).toBe(2);
    await store.load();
    expect(rig.opens()).toBe(2);
    const twice = rigOf();
    twice.failOpens(2);
    const again = storeOf(twice);
    await again.save({ comments: [C1], ...TIMES });
    await again.save({ comments: [C2], ...TIMES });
    expect(twice.opens()).toBe(2);
    await again.save({ comments: [C3], ...TIMES });
    expect(twice.opens()).toBe(3);
    expect((await again.load()).comments).toStrictEqual([C3]);
    expect(twice.opens()).toBe(3);
  });

  it('[IDB-03] a load of garbage records gives only the valid comments and the valid times (invalid and exceptional)', async () => {
    const rig = rigOf();
    const store = storeOf(rig);
    await store.save({ comments: [C1, C2], ...TIMES });
    const comments = rig.disk.get('comments');
    comments?.set('x', 'garbage');
    comments?.set('y', null);
    comments?.set('z', { id: '9', body: 5 });
    comments?.set('w', { ...C3, url: undefined });
    const reads = rig.disk.get('reads');
    reads?.set('times', { lastFullAt: 'soon', lastOkAt: 5 });
    const loaded = await store.load();
    expect(loaded.comments.map((item) => item.id).toSorted((a, b) => a - b)).toStrictEqual([1, 2]);
    expect(loaded.lastFullAt).toBeUndefined();
    expect(loaded.lastOkAt).toBe(5);
    reads?.set('times', 'garbage');
    expect(await store.load()).toMatchObject({ lastFullAt: undefined, lastOkAt: undefined });
    reads?.delete('times');
    expect((await store.load()).lastFullAt).toBeUndefined();
  });

  it('[IDB-04] a save then a load round trips the comments and the two times, a later save replaces the comments, and a missing time stays missing (valid)', async () => {
    const rig = rigOf();
    const store = storeOf(rig);
    expect(await store.load()).toStrictEqual(NOTHING);
    await store.save({ comments: [C1, C2], ...TIMES });
    const loaded = await store.load();
    expect(loaded.comments.toSorted((a, b) => a.id - b.id)).toStrictEqual([C1, C2]);
    expect(loaded.lastFullAt).toBe(TIMES.lastFullAt);
    expect(loaded.lastOkAt).toBe(TIMES.lastOkAt);
    await store.save({ comments: [C3], lastFullAt: undefined, lastOkAt: NOW });
    expect(await store.load()).toStrictEqual({
      comments: [C3],
      lastFullAt: undefined,
      lastOkAt: NOW,
    });
    await store.save(NOTHING);
    expect(await store.load()).toStrictEqual(NOTHING);
  });

  it('[IDB-05] an old database with comments and no times is upgraded and keeps its comments, an empty disk gets both stores, and a current database is not upgraded (valid and exceptional)', async () => {
    const old = rigOf({ version: 1, disk: oldDisk() });
    const store = storeOf(old);
    expect(await store.load()).toStrictEqual({ ...NOTHING, comments: [C1] });
    expect(old.upgrades()).toBe(1);
    expect(old.version()).toBe(2);
    expect([...old.disk.keys()].toSorted(textOrder)).toStrictEqual(['comments', 'reads']);
    await store.save({ comments: [C1, C2], ...TIMES });
    expect((await store.load()).lastOkAt).toBe(TIMES.lastOkAt);
    const fresh = rigOf();
    await storeOf(fresh).load();
    expect(fresh.upgrades()).toBe(1);
    expect([...fresh.disk.keys()].toSorted(textOrder)).toStrictEqual(['comments', 'reads']);
    const current = rigOf({ version: 2, disk: fresh.disk });
    await storeOf(current).load();
    expect(current.upgrades()).toBe(0);
  });

  it('[IDB-06] a write that aborts gives no failure to the caller, keeps the old comments, and the next save works (exceptional)', async () => {
    const rig = rigOf();
    const store = storeOf(rig);
    await store.save({ comments: [C1], ...TIMES });
    rig.abortWrites(true);
    await store.save({ comments: [C2], ...TIMES });
    expect((await store.load()).comments).toStrictEqual([C1]);
    rig.abortWrites(false);
    await store.save({ comments: [C3], ...TIMES });
    expect((await store.load()).comments).toStrictEqual([C3]);
    expect(rig.opens()).toBe(1);
  });
});

function rigSeed(): { readonly version: number; readonly disk: Disk } {
  return {
    version: 2,
    disk: new Map<string, Map<string, unknown>>([
      ['comments', new Map<string, unknown>([['1', C1]])],
      ['reads', new Map<string, unknown>()],
    ]),
  };
}
