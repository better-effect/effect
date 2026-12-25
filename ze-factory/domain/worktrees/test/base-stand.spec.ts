import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { failureOf, valueOf } from '@better-effect/zf-process-rules/testkit';
import { serialLock } from '@better-effect/zf-model';
import { BASE_FETCH_WAITS_MS, fetchBase, standOnBase } from '../src/base-stand.ts';
import type { StandInput } from '../src/base-stand.ts';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const INPUT: StandInput = {
  mainClone: '/main',
  baseRef: 'origin/main',
  startSha: OLD,
  selfPaths: ['ze-factory'],
  follow: true,
  mayMove: true,
  watched: ['ze-factory', 'pnpm-lock.yaml'],
  fetchWaitsMs: [0, 0],
};

function git(seed: GitSeed = {}) {
  return fakeGit({ head: OLD, remote: { 'origin/main': NEW }, ...seed });
}

function failFetches(fake: ReturnType<typeof git>, times: number): void {
  for (let done = 0; done < times; done += 1) {
    fake.failNext('fetch', 'Could not resolve host', 'fetch failed');
  }
}

const moves = (fake: ReturnType<typeof git>): readonly string[] =>
  fake.calls
    .filter((call) => call.method === 'standOn')
    .map((call) => JSON.stringify(call.args[0]));

describe('base stand: unit tests generated from this BDD description: Given a main clone, a base ref that moved on origin and a fake git, When the base is stood on with follow on or off, Then a run without --base-ref moves the clone to the ref when no run reads it, a run with --base-ref stays on its sha, a reader or a dirty clone or a newer agent-director stops the move, and a failing ref read fails as before (ADBS-09), and a failed fetch is tried again with a wait, then the local ref is used and the failure is named, and the fetch runs outside the lock (ADBS-14), an ignored path is no newer self (ADBS-15), and a fetch lock makes the fetches of two stands run one after the other (ADBS-16)', () => {
  it('[ADBS-01] follow and no reader: the clone moves to the base ref and the new sha is the result', async () => {
    const fake = git();
    const stand = valueOf(await run(standOnBase(fake, INPUT)));
    expect(moves(fake)).toStrictEqual(['"origin/main"']);
    expect(stand.mainSha).toBe(NEW);
    expect(stand.behind).toBe(false);
  });

  it('[ADBS-02] no follow (a run pinned with --base-ref): the clone stays on the start sha and the result keeps its three fields', async () => {
    const fake = git();
    const stand = valueOf(await run(standOnBase(fake, { ...INPUT, follow: false })));
    expect(moves(fake)).toStrictEqual([JSON.stringify(OLD)]);
    expect(stand).toStrictEqual({ mainSha: OLD, dirty: [], newerSelf: false });
  });

  it('[ADBS-03] follow with a reader: the clone does not move and the result says it is behind', async () => {
    const fake = git();
    const stand = valueOf(await run(standOnBase(fake, { ...INPUT, mayMove: false })));
    expect(moves(fake)).toStrictEqual([]);
    expect(stand.mainSha).toBe(OLD);
    expect(stand.behind).toBe(true);
    expect(stand.pendingSelf).toBe(false);
  });

  it('[ADBS-04] follow with a dirty clone: the clone stays on its head and is not behind', async () => {
    const fake = git({ status: ['M ze-factory/x.ts'] });
    const stand = valueOf(await run(standOnBase(fake, INPUT)));
    expect(moves(fake)).toStrictEqual([]);
    expect(stand.mainSha).toBe(OLD);
    expect(stand.dirty).toStrictEqual(['M ze-factory/x.ts']);
    expect(stand.behind).toBe(false);
  });

  it('[ADBS-05] follow and the head is already on the ref: nothing moves and the clone is not behind', async () => {
    const fake = git({ head: NEW });
    const stand = valueOf(await run(standOnBase(fake, INPUT)));
    expect(moves(fake)).toStrictEqual([]);
    expect(stand.mainSha).toBe(NEW);
    expect(stand.behind).toBe(false);
  });

  it('[ADBS-06] follow and a watched path changed since the start: the clone does not move, the paths are listed and the self update is pending', async () => {
    const fake = git({ changed: ['ze-factory/a.ts', 'pnpm-lock.yaml'] });
    const stand = valueOf(await run(standOnBase(fake, INPUT)));
    expect(moves(fake)).toStrictEqual([]);
    expect(stand.newerSelf).toBe(true);
    expect(stand.pendingSelf).toBe(true);
    expect(stand.behind).toBe(true);
    expect(stand.changed).toStrictEqual(['ze-factory/a.ts', 'pnpm-lock.yaml']);
  });

  it('[ADBS-07] the list of changed paths in the result holds five paths at most', async () => {
    const many = ['1', '2', '3', '4', '5', '6', '7'].map((name) => `ze-factory/${name}.ts`);
    const stand = valueOf(await run(standOnBase(git({ changed: many }), INPUT)));
    expect(stand.changed).toStrictEqual(many.slice(0, 5));
  });

  it('[ADBS-17] a watched change names the commit of the ref and every changed path, and no watched change names none (valid)', async () => {
    const many = ['1', '2', '3', '4', '5', '6', '7'].map((name) => `ze-factory/${name}.ts`);
    const stand = valueOf(await run(standOnBase(git({ changed: many }), INPUT)));
    expect(stand.newer).toStrictEqual({ sha: NEW, paths: many });
    expect(valueOf(await run(standOnBase(git(), INPUT))).newer).toBeUndefined();
  });

  it('[ADBS-08] follow and the ref cannot be read: the step fails with the git error and moves nothing', async () => {
    const fake = git();
    fake.failNext('revParse', 'bad ref', 'rev-parse failed');
    const failure = failureOf(await run(standOnBase(fake, INPUT)));
    expect(failure.message).toBe('rev-parse failed');
    expect(moves(fake)).toStrictEqual([]);
  });

  it('[ADBS-09] follow and the ref does not exist: the clone stays on its head and is not behind', async () => {
    const fake = git({ remote: {} });
    const stand = valueOf(await run(standOnBase(fake, INPUT)));
    expect(moves(fake)).toStrictEqual([]);
    expect(stand.mainSha).toBe(OLD);
    expect(stand.behind).toBe(false);
  });

  it('[ADBS-15] follow and an ignored predicate: ignored paths are no newer self, the clone moves, and a mix keeps only the other paths', async () => {
    const ignored = (path: string): boolean => path.endsWith('.md');
    const docs = git({ changed: ['ze-factory/docs/a.md'] });
    const moved = valueOf(await run(standOnBase(docs, { ...INPUT, ignored })));
    expect(moved.newerSelf).toBe(false);
    expect(moves(docs)).toStrictEqual(['"origin/main"']);
    const mixed = git({ changed: ['ze-factory/docs/a.md', 'ze-factory/src/b.ts'] });
    const held = valueOf(await run(standOnBase(mixed, { ...INPUT, ignored })));
    expect(held.newerSelf).toBe(true);
    expect(held.changed).toStrictEqual(['ze-factory/src/b.ts']);
    expect(moves(mixed)).toStrictEqual([]);
  });

  it('[ADBS-16] a fetch lock is given: two stands at once fetch one after the other under it, each fetches once, and both read the clone (valid)', async () => {
    const fake = git();
    const fetchLock = serialLock();
    const both = await Promise.all([
      run(standOnBase(fake, { ...INPUT, fetchLock })),
      run(standOnBase(fake, { ...INPUT, fetchLock })),
    ]);
    expect(both.map((answer) => answer.kind)).toStrictEqual(['ok', 'ok']);
    const methods = fake.calls.map((call) => call.method);
    expect(methods.filter((method) => method === 'fetch')).toHaveLength(2);
    expect(methods.filter((method) => method === 'status')).toHaveLength(2);
  });

  it('[ADBS-10] the fetch fails once and then works: the stand is the same as with no failure and has no fetchFailed', async () => {
    const fake = git();
    fake.failNext('fetch', 'Could not resolve host', 'fetch failed');
    const stand = valueOf(await run(standOnBase(fake, INPUT)));
    expect(fake.calls.filter((call) => call.method === 'fetch')).toHaveLength(2);
    expect(stand.mainSha).toBe(NEW);
    expect(stand.fetchFailed).toBeUndefined();
  });

  it('[ADBS-11] the fetch fails on every try and the local ref exists: the stand goes on with the local ref and names the failure', async () => {
    const fake = git();
    failFetches(fake, 3);
    const stand = valueOf(await run(standOnBase(fake, INPUT)));
    expect(fake.calls.filter((call) => call.method === 'fetch')).toHaveLength(3);
    expect(stand.mainSha).toBe(NEW);
    expect(stand.fetchFailed).toBe('Could not resolve host');
    expect(moves(fake)).toStrictEqual(['"origin/main"']);
  });

  it('[ADBS-12] the fetch fails on every try and the ref does not exist locally: the step fails with the fetch error', async () => {
    const fake = git({ remote: {} });
    failFetches(fake, 3);
    const failure = failureOf(await run(standOnBase(fake, INPUT)));
    expect(failure.message).toBe('fetch failed');
    expect(moves(fake)).toStrictEqual([]);
  });

  it('[ADBS-13] no waits are given: the fetch is tried once and a failure is kept with the default waits listed', async () => {
    const fake = git();
    fake.failNext('fetch', 'down', 'fetch failed');
    const fetched = valueOf(await run(fetchBase(fake, [])));
    expect(fetched.ok).toBe(false);
    expect(fake.calls.filter((call) => call.method === 'fetch')).toHaveLength(1);
    expect(BASE_FETCH_WAITS_MS).toStrictEqual([2000, 5000]);
  });

  it('[ADBS-14] a lock is given: the fetch runs before the lock is taken and the rest runs inside it', async () => {
    const fake = git();
    const seen: string[] = [];
    const inner = serialLock();
    const lock = {
      run: <A, E>(work: Parameters<typeof inner.run<A, E>>[0]) => {
        seen.push(
          `lock after ${String(fake.calls.filter((c) => c.method === 'fetch').length)} fetch`,
        );
        return inner.run(work);
      },
    };
    const stand = valueOf(await run(standOnBase(fake, { ...INPUT, lock })));
    expect(seen).toStrictEqual(['lock after 1 fetch']);
    expect(stand.mainSha).toBe(NEW);
  });
});
