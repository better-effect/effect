import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { RunRecord } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { settledBaseOf } from '../src/change-handoff.ts';
import { NO_CHANGE_TEXT } from '../src/proposal-edit.ts';

type Proposal = NonNullable<RunRecord['proposal']>;

const BASE = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);
const COMMITTED: Proposal = { base: BASE, head: HEAD, digest: 'd', verified: false };
const NO_SPEC =
  'expectedRedFailures is true, but the RED commits change no spec file. Add the RED specs, or write the result with expectedRedFailures false.';
const REFUSED_BY_GATE = `The gate red-proof failed: ${NO_SPEC} Send a corrected diff against ${HEAD}`;
const SOURCE = 'packages/kernel/src/scope.ts';
const REPORT = 'packages/kernel/etc/kernel.api.md';
const WRITE = 'pnpm nx run kernel:api-report-write';
const GENERATOR_FAULT = `The director ran \`${WRITE}\` and it failed, so it did not write ${REPORT} again. It printed: error TS2322`;

interface Script {
  readonly state?: 'red' | 'green';
  readonly head?: string;
  readonly proposal?: Proposal;
  readonly diff?: string;
}

function seedOf(script: Script): FinishSeed {
  const { state = 'red', head = HEAD, proposal, diff = '' } = script;
  return {
    state,
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: { head, status: [], diff },
    ...(proposal === undefined ? {} : { run: { proposal } }),
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input' },
    localGates: { red: ['clean-tree', 'has-commits', 'red-proof'] },
    rules: [
      { match: WRITE.split(' '), output: { code: 1, stderr: 'error TS2322' } },
      { match: ['node'] },
    ],
  };
}

async function sent(
  bench: FinishBench,
  seed: FinishSeed,
  input: { readonly base: string; readonly flag: boolean },
): Promise<void> {
  const change = { base: input.base, message: 'Add the red cases' };
  const result = { ...bench.input.result, change, expectedRedFailures: input.flag };
  await prepareFiles(bench, { ...seed, resultText: JSON.stringify(result) });
  await runFinish(bench);
}

function linesOf(bench: FinishBench): readonly (readonly string[])[] {
  return bench.followUps.map((each) => each.lines);
}

function proposalOf(bench: FinishBench): Proposal | undefined {
  return bench.cell.get().slots[0]?.run?.proposal;
}

function commitsOf(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'commitStaged').length;
}

describe('a red change that repairs only expectedRedFailures', () => {
  it('[FOC-01] a change with no edit and the committed head as base runs the gates on that head with no commit, and the old base is stale after it (valid, invalid)', async () => {
    const seed = seedOf({ proposal: COMMITTED });
    const bench = finishBench(seed);
    await sent(bench, seed, { base: HEAD, flag: true });
    expect(linesOf(bench)).toStrictEqual([[REFUSED_BY_GATE]]);
    expect(proposalOf(bench)).toStrictEqual({ ...COMMITTED, base: HEAD });
    await sent(bench, seed, { base: BASE, flag: true });
    expect(linesOf(bench)).toStrictEqual([
      [REFUSED_BY_GATE],
      [`Stale change. Read the updated files and use base ${HEAD}`],
    ]);
    expect(commitsOf(bench)).toBe(0);
  });

  it('[FOC-02] work of an earlier run, with the head as its recorded base, runs the gates again for the same change with no edit (valid)', async () => {
    const taken = { ...COMMITTED, base: HEAD };
    const seed = seedOf({ proposal: taken });
    const bench = finishBench(seed);
    await sent(bench, seed, { base: HEAD, flag: true });
    expect(linesOf(bench)).toStrictEqual([[REFUSED_BY_GATE]]);
    expect(proposalOf(bench)).toStrictEqual(taken);
    expect(commitsOf(bench)).toBe(0);
  });

  it('[FOC-03] [regression] the old base of the committed change still runs the gates and stays the recorded base (valid)', async () => {
    const seed = seedOf({ proposal: COMMITTED });
    const bench = finishBench(seed);
    await sent(bench, seed, { base: BASE, flag: true });
    expect(linesOf(bench)).toStrictEqual([[REFUSED_BY_GATE]]);
    expect(proposalOf(bench)).toStrictEqual(COMMITTED);
    expect(commitsOf(bench)).toBe(0);
  });

  it('[FOC-04] [regression] a change with no edit is refused in green, with no proposal and with a verified proposal, and the record stays as it is (invalid)', async () => {
    const scripts: readonly Script[] = [
      { state: 'green', proposal: COMMITTED },
      { head: BASE },
      { proposal: { ...COMMITTED, verified: true } },
    ];
    for (const script of scripts) {
      const seed = seedOf(script);
      const bench = finishBench(seed);
      await sent(bench, seed, { base: script.head ?? HEAD, flag: false });
      expect(linesOf(bench)).toStrictEqual([[NO_CHANGE_TEXT]]);
      expect(proposalOf(bench)).toStrictEqual(script.proposal);
      expect(commitsOf(bench)).toBe(0);
    }
  });

  it('[FOC-05] after a refused flag the same change with the other value is judged by that value on the same head and passes (valid)', async () => {
    const seed = seedOf({ proposal: COMMITTED });
    const bench = finishBench(seed);
    await sent(bench, seed, { base: HEAD, flag: true });
    await sent(bench, seed, { base: HEAD, flag: false });
    expect(bench.followUps.map((each) => [each.kind, each.gate?.name])).toStrictEqual([
      ['gate', 'red-proof'],
      ['verified', undefined],
    ]);
    expect(proposalOf(bench)).toStrictEqual({ ...COMMITTED, base: HEAD, verified: true });
    expect(commitsOf(bench)).toBe(0);
  });

  it('[FOC-06] a generator that fails during such a change is named beside the finding of the gate (exceptional)', async () => {
    const seed = seedOf({ proposal: COMMITTED, diff: `${SOURCE}\n` });
    const base = finishBench(seed);
    const bench: FinishBench = {
      ...base,
      deps: {
        ...base.deps,
        generators: [
          {
            when: '^packages/([a-z-]+)/src/',
            writes: 'packages/$1/etc/$1.api.md',
            command: ['pnpm', 'nx', 'run', '$1:api-report-write'],
          },
        ],
        exists: (file) => async () => Promise.resolve(ok(file === `${WORKTREE}/${REPORT}`)),
      },
    };
    await sent(bench, seed, { base: HEAD, flag: true });
    expect(linesOf(bench)).toStrictEqual([[REFUSED_BY_GATE, GENERATOR_FAULT]]);
    expect(bench.followUps[0]?.gate?.findings.map((found) => found.what)).toStrictEqual([
      NO_SPEC,
      GENERATOR_FAULT,
    ]);
    expect(commitsOf(bench)).toBe(0);
  });

  it('[FOC-07] when the gates pass for such a change, the settled base of the stored run is the head that the result named (valid)', async () => {
    const seed = seedOf({ proposal: COMMITTED });
    const bench = finishBench(seed);
    await sent(bench, seed, { base: HEAD, flag: false });
    expect(settledBaseOf(bench.cell.get().slots[0]?.run ?? {})).toBe(HEAD);
    expect(commitsOf(bench)).toBe(0);
  });
});
