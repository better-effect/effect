import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { BODY_LIMIT, etagStore, etagText, loadEtags, saveEtags } from '../src/etag-file.ts';
import { trackerPort } from '../src/tracker-port.ts';

const KEY = 'api\nrepos/o/r/issues/7/comments?per_page=100\n--jq\n.[]';

function folder(): string {
  return mkdtempSync(path.join(tmpdir(), 'etf-'));
}

function kept(n: number): readonly [string, { readonly etag: string; readonly body: string }] {
  return [`${KEY}${String(n)}`, { etag: `W/"e${String(n)}"`, body: `{"n":${String(n)}}` }];
}

describe('the ETag memory kept across restarts: unit tests generated from this BDD description: Given the conditional reads of the tracker and a file in the home of the director, When the store keeps entries, is flushed and is loaded again, Then the entries round-trip in their order, the file holds at most the bounded number of entries, a corrupt or foreign file is ignored, no key or tag that names a secret and no oversized body is stored, the file is written on a timer of ghBudget.etagSaveMs and at the flush of the tracker port, and a port with no file or etagSaveMs 0 writes nothing', () => {
  it('[ETF-01] entries round-trip through the file in their order (valid)', () => {
    const dir = folder();
    const file = path.join(dir, 'gh-etags.json');
    expect(saveEtags(file, [kept(1), kept(2)], 10)).toBe(true);
    expect(loadEtags(file, 10)).toStrictEqual([kept(1), kept(2)]);
    rmSync(dir, { recursive: true });
  });

  it('[ETF-02] the file keeps only the newest entries up to the bound, and the load is bounded too (valid)', () => {
    const list = [kept(1), kept(2), kept(3)];
    const parsed: unknown = JSON.parse(etagText(list, 2));
    expect(parsed).toStrictEqual({
      version: 1,
      entries: [kept(2), kept(3)].map(([key, value]) => [key, value.etag, value.body]),
    });
    const dir = folder();
    const file = path.join(dir, 'gh-etags.json');
    saveEtags(file, list, 3);
    expect(loadEtags(file, 1)).toStrictEqual([kept(3)]);
    rmSync(dir, { recursive: true });
  });

  it('[ETF-03] a missing, corrupt or foreign file loads nothing, and odd rows are skipped (invalid)', () => {
    const dir = folder();
    const file = path.join(dir, 'gh-etags.json');
    expect(loadEtags(file, 10)).toStrictEqual([]);
    writeFileSync(file, '{not json');
    expect(loadEtags(file, 10)).toStrictEqual([]);
    writeFileSync(file, JSON.stringify({ version: 2, entries: [] }));
    expect(loadEtags(file, 10)).toStrictEqual([]);
    writeFileSync(file, JSON.stringify({ version: 1, entries: [[KEY, 'e', 'b'], [1, 2, 3], 'x'] }));
    expect(loadEtags(file, 10)).toStrictEqual([[KEY, { etag: 'e', body: 'b' }]]);
    rmSync(dir, { recursive: true });
  });

  it('[ETF-04] a key or a tag that names a secret and a body over the limit are never stored (exceptional)', () => {
    const text = etagText(
      [
        ['api\n-H\nAuthorization: token abc', { etag: 'e', body: 'b' }],
        [KEY, { etag: 'bearer x', body: 'b' }],
        [`${KEY}big`, { etag: 'e', body: 'x'.repeat(BODY_LIMIT + 1) }],
        kept(1),
      ],
      10,
    );
    expect(text).not.toMatch(/authorization|bearer/iu);
    expect(text.length).toBeLessThan(BODY_LIMIT);
    const parsed: unknown = JSON.parse(text);
    expect(parsed).toStrictEqual({
      version: 1,
      entries: [[kept(1)[0], kept(1)[1].etag, kept(1)[1].body]],
    });
  });

  it('[ETF-05] the store writes when the save time has passed and at a flush, and a new store loads the entries (valid)', () => {
    const dir = folder();
    const file = path.join(dir, 'state', 'gh-etags.json');
    const time = { at: 0 };
    const store = etagStore({ file, entries: 2, saveEveryMs: 60_000, now: () => time.at });
    const [key, value] = kept(1);
    store.memory.keep(key, value);
    expect(loadEtags(file, 2)).toStrictEqual([]);
    time.at = 60_000;
    store.memory.keep(...kept(2));
    expect(loadEtags(file, 2)).toHaveLength(2);
    store.memory.keep(...kept(3));
    expect(store.flush()).toBe(true);
    const again = etagStore({ file, entries: 2, saveEveryMs: 60_000, now: () => time.at });
    expect(again.memory.entries()).toStrictEqual([kept(2), kept(3)]);
    expect(again.memory.get(kept(3)[0])).toStrictEqual(kept(3)[1]);
    rmSync(dir, { recursive: true });
  });

  it('[ETF-06] the tracker port flushes its file and holds no token, and with no file or etagSaveMs 0 it has no flush (valid)', () => {
    const dir = folder();
    const file = path.join(dir, 'gh-etags.json');
    const spawned: ExecInput[] = [];
    const exec: Exec = (input) => {
      spawned.push(input);
      return async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' }));
    };
    const base = {
      repository: 'o/r',
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: '/nonexistent-body-folder',
      exec,
      trustedLogins: [],
    };
    const budget = { cacheEntries: 5, reservePercent: 15, etagSaveMs: 60_000 };
    const port = trackerPort({ ...base, budget, etagFile: file });
    expect(typeof port.flush).toBe('function');
    port.flush?.();
    expect(trackerPort({ ...base, budget }).flush).toBeUndefined();
    expect(
      trackerPort({ ...base, budget: { ...budget, etagSaveMs: 0 }, etagFile: file }).flush,
    ).toBeUndefined();
    expect(spawned).toHaveLength(0);
    rmSync(dir, { recursive: true });
  });

  it('[ETF-07] a store whose folder cannot be made reports a failed flush and keeps working (exceptional)', () => {
    const dir = folder();
    const blocker = path.join(dir, 'file');
    writeFileSync(blocker, 'x');
    const store = etagStore({
      file: path.join(blocker, 'gh-etags.json'),
      entries: 2,
      saveEveryMs: 60_000,
      now: () => 0,
    });
    store.memory.keep(...kept(1));
    expect(store.flush()).toBe(false);
    expect(store.memory.get(kept(1)[0])).toStrictEqual(kept(1)[1]);
    expect(readFileSync(blocker, 'utf8')).toBe('x');
    rmSync(dir, { recursive: true });
  });
});
