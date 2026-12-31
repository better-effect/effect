import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { failureOf, valueOf } from '@better-effect/zf-process-rules/testkit';
import { fakeGit } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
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
  watched: ['ze-factory'],
};

function git(seed: GitSeed = {}) {
  return fakeGit({ head: OLD, remote: { 'origin/main': NEW }, ...seed });
}

const moves = (fake: ReturnType<typeof git>): readonly string[] =>
  fake.calls
    .filter((call) => call.method === 'standOn')
    .map((call) => JSON.stringify(call.args[0]));

describe('base stand over the process pages: unit tests generated from this BDD description: Given a main clone that is behind and a worker that reads only the process pages there, When the base is stood on, Then the clone stays while the move would change such a page (ADBQ-01), it moves when the move changes none and no other run reads the clone (ADBQ-02), and a list of changed pages that cannot be read moves nothing (ADBQ-03)', () => {
  it('[ADBQ-01] follow with a worker that reads the process pages: the clone stays while the move would change such a page, and it is behind (valid)', async () => {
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

  it('[ADBQ-02] [regression] follow with a worker that reads the process pages: the clone moves when the move changes no page, and a reader of the whole clone still stops it (valid, invalid)', async () => {
    const free = git({ head: MID });
    expect(valueOf(await run(standOnBase(free, { ...INPUT, pages: PAGES }))).mainSha).toBe(NEW);
    expect(moves(free)).toStrictEqual(['"origin/main"']);
    const read = git({ head: MID });
    const input = { ...INPUT, pages: PAGES, mayMove: false };
    expect(valueOf(await run(standOnBase(read, input))).mainSha).toBe(MID);
    expect(moves(read)).toStrictEqual([]);
  });

  it('[ADBQ-5295-1] a changed file under the folder of the pages that is no page lets the clone move, and a page beside it stops it (near miss)', async () => {
    const isPage = (path: string): boolean => path.includes('/docs/');
    const code = 'ze-factory/jobs/heal/test/job.spec.ts';
    const input = { ...INPUT, pages: [...PAGES, 'ze-factory/jobs'], isPage, ignored: () => true };
    const headAfter = async (files: readonly string[]): Promise<string> => {
      const fake = git({ head: MID, changedBy: { [`${MID}..${NEW}`]: files } });
      return valueOf(await run(standOnBase(fake, input))).mainSha;
    };
    expect(await headAfter([code])).toBe(NEW);
    expect(await headAfter([code, 'ze-factory/jobs/heal/docs/task.md'])).toBe(MID);
  });

  it('[ADBQ-03] follow and the changed pages cannot be read: the step fails with the git error and moves nothing (exceptional)', async () => {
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
