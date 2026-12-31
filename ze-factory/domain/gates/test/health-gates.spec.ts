import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ok, panic } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { GitPort } from '@better-effect/zf-ports';
import { MAIN_SHA, RUNNER, WORKTREE, again, setup } from './support/gate-bench.ts';
import type { Made, Setup } from './support/gate-bench.ts';
import type { GateInput } from '../src/gates.ts';

const ROUNDS = 3;
const NEXT_MAIN = 'd'.repeat(40);
const NEXT_HEAD = 'e'.repeat(40);
const GIT = {
  diff: 'tools/src/a.ts\n',
  mergeBases: { [`${WORKTREE}|origin/main`]: MAIN_SHA },
};
const PULL = { number: 7, branch: 'issue-3570', body: 'Closes #3570' };

type Stage = GateInput['state'];

function listedGates(stage: Stage): NonNullable<GateInput['localGates']> {
  const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
  const config: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const lists = isRecord(config) ? config['localGates'] : undefined;
  return isLists(lists) ? lists[stage] : panic(new Error(`${file} lists no local gates`));
}

function isLists(
  value: unknown,
): value is Readonly<Record<Stage, NonNullable<GateInput['localGates']>>> {
  return isRecord(value) && Array.isArray(value['red']) && Array.isArray(value['green']);
}

function treeOf(stage: Stage, more: Partial<Setup> = {}): Made {
  return setup({
    runner: RUNNER,
    input: { state: stage, localGates: listedGates(stage), pull: PULL },
    git: GIT,
    ...more,
  });
}

function heavyRuns(made: Made): readonly string[] {
  return made.exec.calls
    .filter((call) => call.heavy === true)
    .map((call) => [call.command, ...call.args].join(' '));
}

function reuses(made: Made): number {
  return made.log.events.filter((event) => event.event === 'gate-pass-reused').length;
}

async function rounds(made: Made): Promise<void> {
  for (let round = 0; round < ROUNDS; round += 1) {
    expect((await again(made)).kind).toBe('pass');
  }
}

function countsOf(runs: readonly string[]): readonly number[] {
  return [...new Set(runs)].map((run) => runs.filter((each) => each === run).length);
}

function mainMoves(at: { moved: boolean }): NonNullable<Setup['tweak']> {
  return (git): GitPort => ({
    ...git,
    revParse: (ref, cwd) =>
      at.moved && ref === 'origin/main'
        ? async () => Promise.resolve(ok(NEXT_MAIN))
        : git.revParse(ref, cwd),
  });
}

describe('health of the gates: unit tests generated from this BDD description: Given the local gates of the config file of the repository and a tree that passes them, When a run asks for the same gates again and again, as the runs of 2026-12-24 did, Then each heavy command of a gate runs one time for one tree of green and of red, also when main moves between two rounds of green, and a new tree runs each of them one time more (HLB-10 to HLB-13)', () => {
  it.each(['green', 'red'] as const)(
    '[HLB-10] three rounds of %s on one tree run each heavy command once and reuse each pass in the later rounds (valid)',
    async (stage) => {
      const made = treeOf(stage);
      await rounds(made);
      const runs = heavyRuns(made);
      expect(runs.length).toBeGreaterThanOrEqual(4);
      expect(countsOf(runs)).toStrictEqual(runs.map(() => 1));
      expect(reuses(made)).toBeGreaterThanOrEqual(4 * (ROUNDS - 1));
    },
  );

  it('[HLB-11] main that moves between two rounds of green gives no second run on the same tree (valid)', async () => {
    const at = { moved: false };
    const made = treeOf('green', { tweak: mainMoves(at) });
    await rounds(made);
    const before = heavyRuns(made);
    at.moved = true;
    await rounds(made);
    expect(heavyRuns(made)).toStrictEqual(before);
  });

  it('[HLB-12] a new tree runs each heavy command one time more, so the bound does not come from gates that never run (invalid)', async () => {
    const first = treeOf('green');
    await rounds(first);
    const next = treeOf('green', {
      passes: first.passes,
      git: { ...GIT, heads: { [WORKTREE]: NEXT_HEAD } },
    });
    await rounds(next);
    expect(heavyRuns(next)).toStrictEqual(heavyRuns(first));
  });

  it('[HLB-13] a runner with no fingerprint has no memory of a pass, so each round runs again: the runner must always have one (exceptional)', async () => {
    const made = treeOf('green', { runner: undefined });
    await rounds(made);
    expect(countsOf(heavyRuns(made)).every((count) => count === ROUNDS)).toBe(true);
    expect(reuses(made)).toBe(0);
  });
});
