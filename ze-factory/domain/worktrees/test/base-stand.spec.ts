import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { failureOf, valueOf } from '@better-effect/zf-process-rules/testkit';
import { standOnBase } from '../src/base-stand.ts';
import type { StandInput } from '../src/base-stand.ts';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const MID = 'c'.repeat(40);
const PAGES: readonly string[] = ['AGENTS.md', 'ai-sdlc'];
const INPUT: StandInput = {
  mainClone: '/main',
  baseRef: 'origin/main',
  startSha: OLD,
  selfPaths: ['ze-factory'],
  follow: true,
  mayMove: true,
  watched: ['ze-factory', 'pnpm-lock.yaml'],
};

function git(seed: GitSeed = {}) {
  return fakeGit({ head: OLD, remote: { 'origin/main': NEW }, ...seed });
}

const moves = (fake: ReturnType<typeof git>): readonly string[] =>
  fake.calls
    .filter((call) => call.method === 'standOn')
    .map((call) => JSON.stringify(call.args[0]));

describe('base stand: unit tests generated from this BDD description: Given a main clone, a base ref that moved on origin and a fake git, When the base is stood on with follow on or off, Then a run without --base-ref moves the clone to the ref when no run reads it, a run with --base-ref stays on its sha, a reader or a dirty clone or a newer agent-director stops the move, and a failing ref read fails as before (ADBS-09), and a worker that reads only the process pages stops only a move that changes such a page (ADBS-12, ADBS-13, ADBS-14)', () => {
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

  it('[ADBS-10] follow and an ignored predicate: ignored paths are no newer self, the clone moves, and a mix keeps only the other paths', async () => {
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

  it('[ADBS-11] a stand with fetched on reads the refs without a fetch of its own, and with fetched off it fetches once (valid, invalid)', async () => {
    const skipped = git();
    valueOf(await run(standOnBase(skipped, { ...INPUT, fetched: true })));
    expect(skipped.calls.filter((call) => call.method === 'fetch')).toHaveLength(0);
    const fetching = git();
    valueOf(await run(standOnBase(fetching, INPUT)));
    expect(fetching.calls.filter((call) => call.method === 'fetch')).toHaveLength(1);
  });

  it('[ADBS-12] follow with a worker that reads the process pages: the clone stays while the move would change such a page, and it is behind (valid)', async () => {
    const fake = git({
      head: MID,
      changedBy: { [`${MID}..${NEW}`]: ['ai-sdlc/routes/in-red.md'] },
    });
    const stand = valueOf(await run(standOnBase(fake, { ...INPUT, pages: PAGES })));
    expect(moves(fake)).toStrictEqual([]);
    expect(stand).toMatchObject({ mainSha: MID, behind: true, pendingSelf: false });
    expect(
      fake.calls.some(
        (call) =>
          call.method === 'changedFiles' &&
          JSON.stringify(call.args) === JSON.stringify([MID, NEW, PAGES]),
      ),
    ).toBe(true);
  });

  it('[ADBS-13] follow with a worker that reads the process pages: the clone moves when the move changes no page, and a reader of the whole clone still stops it (valid, invalid)', async () => {
    const free = git({ head: MID });
    expect(valueOf(await run(standOnBase(free, { ...INPUT, pages: PAGES }))).mainSha).toBe(NEW);
    expect(moves(free)).toStrictEqual(['"origin/main"']);
    const read = git({ head: MID });
    const input = { ...INPUT, pages: PAGES, mayMove: false };
    expect(valueOf(await run(standOnBase(read, input))).mainSha).toBe(MID);
    expect(moves(read)).toStrictEqual([]);
  });

  it('[ADBS-14] follow and the changed pages cannot be read: the step fails with the git error and moves nothing (exceptional)', async () => {
    const fake = git({ head: MID });
    const { changedFiles } = fake;
    let reads = 0;
    const failing = {
      ...fake,
      changedFiles: (from: string, to: string, paths: readonly string[]) => {
        reads += 1;
        if (reads === 2) fake.failNext('changedFiles', 'bad object', 'git diff failed');
        return changedFiles(from, to, paths);
      },
    };
    const failure = failureOf(await run(standOnBase(failing, { ...INPUT, pages: PAGES })));
    expect(failure.message).toBe('git diff failed');
    expect(moves(fake)).toStrictEqual([]);
  });
});
