import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { scratchBasesOf } from '../src/finish-scratch-bases.ts';

const SCRATCH_ROOT = `${SAMPLE_MAIN_CLONE}/.worktrees/scratch/${SAMPLE_RUN.replaceAll('/', '-')}`;
const ROOM = `${SCRATCH_ROOT}/room`;
const SECOND = `${SCRATCH_ROOT}/red-review-7-scratch`;
const SLOT = 'mbp-worker-1';
const SLOT_ROOM = `${SAMPLE_MAIN_CLONE}/.worktrees/scratch/slot-${SLOT}/room`;
const LIST_FILE = `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`;
const BASE_SHA = '9ca58403'.padEnd(40, '0');
const OTHER_SHA = 'e'.repeat(40);

function lineOf(path: string, sha: string | undefined): string {
  const info = { path, base: 'origin/main', conflicts: [], prepared: true };
  return `${JSON.stringify(sha === undefined ? info : { ...info, sha })}\n`;
}

function treeOf(path: string, head: string): { path: string; head: string; branch: undefined } {
  return { path, head, branch: undefined };
}

async function basesOf(seed: FinishSeed): Promise<readonly string[]> {
  const bench: FinishBench = finishBench({ state: 'plan', effects: [], ...seed });
  await prepareFiles(bench, seed);
  const found = await run(scratchBasesOf(bench.deps, bench.input.run, SLOT));
  return found.kind === 'ok' ? found.value : ['the op failed'];
}

function seedOf(list: string, worktrees: readonly ReturnType<typeof treeOf>[]): FinishSeed {
  return { state: 'plan', effects: [], texts: { [LIST_FILE]: list }, git: { worktrees } };
}

describe('scratch bases of a run: unit tests generated from this BDD description: Given the scratch list of a run that holds the sha that the director recorded for each scratch worktree, When the effects of a result are gathered, Then the recorded sha of a listed worktree that git still shows at that sha is a scratch base (SCB-01), also when it is the kept room of the slot (SCB-05), a sha that git does not show there, a line with no sha and a worktree that git does not list give no base (SCB-02), and a missing, unreadable or model-appended list gives no base and no failure (SCB-03)', () => {
  it('[SCB-01] the recorded sha of the room and of another scratch that git shows at that sha are both bases, once each (valid)', async () => {
    const list = lineOf(ROOM, BASE_SHA) + lineOf(SECOND, OTHER_SHA) + lineOf(ROOM, BASE_SHA);
    const bases = await basesOf(seedOf(list, [treeOf(ROOM, BASE_SHA), treeOf(SECOND, OTHER_SHA)]));
    expect(bases).toStrictEqual([BASE_SHA, OTHER_SHA]);
  });

  it('[SCB-05] the room of the slot of this run is a base, and the room of another slot, a folder beside the room and a moved room are not (valid, invalid)', async () => {
    const listed = lineOf(SLOT_ROOM, BASE_SHA);
    expect(await basesOf(seedOf(listed, [treeOf(SLOT_ROOM, BASE_SHA)]))).toStrictEqual([BASE_SHA]);
    expect(await basesOf(seedOf(listed, [treeOf(SLOT_ROOM, OTHER_SHA)]))).toStrictEqual([]);
    for (const path of [SLOT_ROOM.replace(SLOT, 'mbp-worker-2'), `${SLOT_ROOM}-2`]) {
      expect(await basesOf(seedOf(lineOf(path, BASE_SHA), [treeOf(path, BASE_SHA)]))).toStrictEqual(
        [],
      );
    }
  });

  it('[SCB-02] a worktree that moved to another commit, a line with no sha and a worktree that git does not list give no base (invalid)', async () => {
    expect(await basesOf(seedOf(lineOf(ROOM, BASE_SHA), [treeOf(ROOM, OTHER_SHA)]))).toStrictEqual(
      [],
    );
    expect(await basesOf(seedOf(lineOf(ROOM, undefined), [treeOf(ROOM, BASE_SHA)]))).toStrictEqual(
      [],
    );
    expect(await basesOf(seedOf(lineOf(ROOM, BASE_SHA), []))).toStrictEqual([]);
  });

  it('[SCB-03] lines that a model appends never add a base: a path outside the scratch root, with .., broken lines and a sha that is no text (exceptional)', async () => {
    const outside = '/elsewhere/worktrees/other-job';
    const climbing = `${SCRATCH_ROOT}/../other-run/red-1-scratch`;
    const list = [
      lineOf(outside, OTHER_SHA),
      lineOf(SAMPLE_MAIN_CLONE, OTHER_SHA),
      lineOf(climbing, OTHER_SHA),
      'not json\n',
      `${JSON.stringify({ path: ROOM, sha: 7 })}\n`,
      `${JSON.stringify({ path: ROOM, sha: '' })}\n`,
    ].join('');
    const trees = [outside, SAMPLE_MAIN_CLONE, climbing, ROOM].map((path) =>
      treeOf(path, OTHER_SHA),
    );
    expect(await basesOf(seedOf(list, trees))).toStrictEqual([]);
  });

  it('[SCB-04] a missing list, a list that is a link or a FIFO and a failing worktree listing give no base and no failure (exceptional)', async () => {
    expect(await basesOf({ state: 'plan', effects: [] })).toStrictEqual([]);
    for (const kind of ['link', 'fifo'] as const) {
      const seed = {
        ...seedOf(lineOf(ROOM, BASE_SHA), [treeOf(ROOM, BASE_SHA)]),
        special: { [LIST_FILE]: kind },
      };
      expect(await basesOf(seed)).toStrictEqual([]);
    }
    const seed = seedOf(lineOf(ROOM, BASE_SHA), [treeOf(ROOM, BASE_SHA)]);
    const bench: FinishBench = finishBench(seed);
    await prepareFiles(bench, seed);
    bench.git.failNext('worktrees', 'fatal: not a git repository');
    const found = await run(scratchBasesOf(bench.deps, bench.input.run, SLOT));
    expect(found.kind === 'ok' ? found.value : undefined).toStrictEqual([]);
  });
});
