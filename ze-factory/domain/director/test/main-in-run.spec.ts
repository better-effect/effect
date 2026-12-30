import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { GitError, NO_LIMIT } from '@better-effect/zf-model';
import type { RunRecord } from '@better-effect/zf-model';
import { SAMPLE_RUN_DIR, SAMPLE_SLOT, sampleOrder } from '@better-effect/zf-testkit';
import { heldOf } from '../src/finish-common.ts';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { FinishResult } from '../src/finish-types.ts';

const BASE = 'b'.repeat(40);
const COMMITTED = 'c'.repeat(40);
const MERGED = 'd'.repeat(40);
const CLEARED = 'environment: the conflict with main is cleared, the next run merges main';
const FAULTS = { retryWaitsSeconds: [], requeues: 0, requeueSeconds: 60, generateTries: 0 };

const FROZEN_SPEC = 'packages/a.spec.ts';

interface Case {
  readonly on?: boolean;
  readonly behind?: number;
  readonly conflicts?: readonly string[];
  readonly gateRounds?: number;
  readonly cause?: string;
  readonly prepareFault?: string;
  readonly moveFails?: boolean;
  readonly noLimit?: boolean;
  readonly noConflictFile?: boolean;
  readonly mainFiles?: readonly string[];
  readonly testsAfterMain?: boolean;
}

interface Made {
  readonly bench: FinishBench;
  readonly ended: FinishResult;
  readonly record: RunRecord | undefined;
  readonly told: string;
  readonly prepared: readonly string[];
}

const PROPOSAL = Object.freeze({
  base: BASE,
  head: COMMITTED,
  digest: 'x',
  verified: true,
  commits: 1,
});

async function finished(input: Case, seed: FinishSeed, text: object): Promise<Made> {
  const { on = true, behind = 3, conflicts = [], moveFails = false } = input;
  const heads = { value: seed.run?.proposal === undefined ? BASE : COMMITTED };
  const prepared: string[] = [];
  const full: FinishSeed = {
    state: 'green',
    orderPatch: {
      workflow: { name: 'Features', expedited: false },
      facts: { ...sampleOrder().facts, frozenSha: 'f'.repeat(40) },
    },
    noReleaseReason: true,
    effects: [],
    rules: [{ match: ['node'] }, { match: ['pnpm'] }],
    ...seed,
  };
  const bench = finishBench(full);
  await prepareFiles(bench, {
    ...full,
    resultText: JSON.stringify({ ...bench.input.result, ...text }),
  });
  await run(bench.files.runs.write(`${SAMPLE_RUN_DIR}/inputs`, 'main-conflicts.md', 'old\n'));
  const ended = await runFinish({
    ...bench,
    deps: {
      ...bench.deps,
      faults: { ...FAULTS, mergeMainInRun: on, testsAfterMain: input.testsAfterMain === true },
      ...(input.noLimit === true
        ? { rounds: { inputRounds: NO_LIMIT, gateRounds: NO_LIMIT } }
        : {}),
      exists: (file) => async () =>
        Promise.resolve(
          ok(
            (file.endsWith('/inputs/main-conflicts.md') && input.noConflictFile !== true) ||
              file.endsWith('.ts'),
          ),
        ),
      mergedTree: (merged) => async () => {
        prepared.push(merged.head);
        return Promise.resolve(ok(input.prepareFault));
      },
      git: {
        ...bench.deps.git,
        head: () => async () => Promise.resolve(ok(heads.value)),
        diff: (_cwd, range) => async () =>
          Promise.resolve(
            ok(range.endsWith('origin/main') ? (input.mainFiles ?? []).join('\n') : FROZEN_SPEC),
          ),
        commitStaged: () => async () => {
          heads.value = COMMITTED;
          return Promise.resolve(ok(undefined));
        },
        countCommits: () => async () => Promise.resolve(ok(behind)),
        mergedCommit: () => async () => Promise.resolve(ok({ sha: MERGED, conflicts })),
        merge: () => async () => {
          if (moveFails) {
            return Promise.resolve(err(new GitError({ message: 'no', args: [], stderr: '' })));
          }
          heads.value = MERGED;
          return Promise.resolve(ok('merged' as const));
        },
      },
    },
  });
  const told = bench.followUps.flatMap((each) => each.lines).join('\n');
  return { bench, ended, record: heldOf(bench.deps, SAMPLE_SLOT)?.run, told, prepared };
}

async function changed(input: Case = {}): Promise<Made> {
  return finished(
    input,
    { git: { status: [' M packages/a.ts'] } },
    { outcome: 'needs-input', change: { base: BASE, message: 'Take the text of main' } },
  );
}

function again(last: RunRecord | undefined): Partial<RunRecord> {
  if (last === undefined) return {};
  const { gateRounds, mainMerge = MERGED, progressMarks = [] } = last;
  return { gateRounds, mainMerge, progressMarks };
}

async function gaveUp(input: Case = {}, proposal = true, last?: RunRecord): Promise<Made> {
  return finished(
    input,
    {
      run: {
        gateRounds: input.gateRounds ?? 0,
        ...(proposal ? { proposal: PROPOSAL } : {}),
        ...again(last),
      },
    },
    { outcome: 'failed', releaseReason: 'stopped', cause: input.cause ?? CLEARED },
  );
}

function mergedEvents(bench: FinishBench): readonly unknown[] {
  return bench.log.events.filter((each) => each.event === 'main-merged').map((each) => each.detail);
}

describe('main merged inside the run: unit tests generated from this BDD description: Given a run whose branch conflicted with main and the config key faults.mergeMainInRun, When a change clears the conflict, Then the director merges main on top of the commit and the next step uses the merged head (MIR-01), a conflict that stays merges nothing (MIR-02), and with the key off nothing merges (MIR-03); When the model ends the run only for the merge, Then the director merges main and the same run goes on (MIR-04), also when main is merged already (MIR-05), and the run ends as before with the key off, with another cause, with no commit, at the round limit or when git cannot merge (MIR-06, MIR-07); When the prepare after the merge fails, Then the follow-up names the fault (MIR-08); When the limits file has no count of gate rounds, Then the run goes on after each new commit and ends when the model sent no new commit since the last try (MIR-09, MIR-10); When main changed a frozen spec and the key faults.testsAfterMain is on, Then a change merges main also with no conflict (MIR-11)', () => {
  it('[MIR-01] a change that clears the conflict is merged in the same run, the tree is prepared again and the proposal holds the merged head (valid)', async () => {
    const { bench, record, prepared, told } = await changed();
    expect(record?.proposal?.head).toBe(MERGED);
    expect(prepared).toStrictEqual([MERGED]);
    expect(mergedEvents(bench)).toStrictEqual([
      { path: WORKTREE, sha: MERGED, commits: 3, inRun: true },
    ]);
    expect(told).toContain(MERGED);
  });

  it('[MIR-02] a conflict that stays moves nothing (invalid)', async () => {
    const { bench, record, prepared } = await changed({ conflicts: ['packages/a.ts'] });
    expect(record?.proposal?.head).toBe(COMMITTED);
    expect(prepared).toStrictEqual([]);
    expect(mergedEvents(bench)).toStrictEqual([]);
  });

  it('[MIR-03] with the key off a change merges nothing (valid)', async () => {
    const { bench, record } = await changed({ on: false });
    expect(record?.proposal?.head).toBe(COMMITTED);
    expect(mergedEvents(bench)).toStrictEqual([]);
  });

  it('[MIR-04] a run that ends only for the merge gets main and a follow-up, and a later hand-off starts from the merged head (valid)', async () => {
    const { bench, ended, record, told } = await gaveUp();
    expect(ended.kind).toBe('follow-up');
    expect(record?.mainMerge).toBe(MERGED);
    expect(record?.proposal).toBeUndefined();
    expect(record?.gateRounds).toBe(1);
    expect(told).toContain(MERGED);
    expect(bench.followUps.map((each) => each.kind)).toStrictEqual(['verified']);
  });

  it('[MIR-05] when the branch holds main already, the run goes on and keeps its proposal (valid)', async () => {
    const { ended, record, told, prepared } = await gaveUp({ behind: 0 });
    expect(ended.kind).toBe('follow-up');
    expect(record?.proposal).toStrictEqual(PROPOSAL);
    expect(told).toContain(COMMITTED);
    expect(prepared).toStrictEqual([]);
  });

  it('[MIR-06] the run ends as before with the key off, with another cause and with no commit of the run (invalid)', async () => {
    for (const made of [
      await gaveUp({ on: false }),
      await gaveUp({ cause: 'environment: the network is down' }),
      await gaveUp({}, false),
    ]) {
      expect(made.ended.kind).toBe('finished');
      expect(mergedEvents(made.bench)).toStrictEqual([]);
    }
  });

  it('[MIR-07] the run ends as before at the round limit, with a conflict and when git cannot move the branch (exceptional)', async () => {
    const limit = finishBench().deps.rounds.gateRounds;
    for (const made of [
      await gaveUp({ gateRounds: limit }),
      await gaveUp({ conflicts: ['packages/a.ts'] }),
      await gaveUp({ moveFails: true }),
    ]) {
      expect(made.ended.kind).toBe('finished');
      expect(mergedEvents(made.bench)).toStrictEqual([]);
    }
  });

  it('[MIR-08] a prepare that fails after the merge does not end the run, and the follow-up names the fault (exceptional)', async () => {
    const { ended, told } = await gaveUp({ prepareFault: 'prepare-failed: install' });
    expect(ended.kind).toBe('follow-up');
    expect(told).toContain('prepare-failed: install');
  });

  it('[MIR-09] with no limit of gate rounds a run that gives up again and again with no new commit ends, also when main moves each time (exceptional)', async () => {
    const first = await gaveUp({ noLimit: true });
    expect(first.ended.kind).toBe('follow-up');
    const second = await gaveUp({ noLimit: true }, false, first.record);
    expect(second.ended.kind).toBe('follow-up');
    const third = await gaveUp({ noLimit: true }, false, second.record);
    expect(third.ended.kind).toBe('finished');
    expect(mergedEvents(third.bench)).toStrictEqual([]);
    expect(third.bench.log.events.map((each) => each.event)).toContain('run-no-progress');
  });

  it('[MIR-10] with no limit of gate rounds a branch that holds main already gets one follow-up for one commit, and a new commit gets one more (valid, exceptional)', async () => {
    const first = await gaveUp({ noLimit: true, behind: 0 });
    expect(first.ended.kind).toBe('follow-up');
    const same = await gaveUp({ noLimit: true, behind: 0 }, true, first.record);
    expect(same.ended.kind).toBe('finished');
    const other = await gaveUp({ noLimit: true, behind: 0 }, false, first.record);
    expect(other.ended.kind).toBe('follow-up');
  });

  it('[MIR-11] with no conflict a change merges main only when main changed a frozen spec and testsAfterMain is on (valid, invalid)', async () => {
    const quiet = { noConflictFile: true, testsAfterMain: true };
    const moved = await changed({ ...quiet, mainFiles: [FROZEN_SPEC] });
    expect(moved.record?.proposal?.head).toBe(MERGED);
    expect(moved.told).toContain(`Main changed what these frozen specs test: ${FROZEN_SPEC}.`);
    for (const made of [
      await changed({ ...quiet, mainFiles: ['packages/other.ts'] }),
      await changed({ ...quiet, testsAfterMain: false, mainFiles: [FROZEN_SPEC] }),
    ]) {
      expect(made.record?.proposal?.head).toBe(COMMITTED);
      expect(mergedEvents(made.bench)).toStrictEqual([]);
    }
  });
});
