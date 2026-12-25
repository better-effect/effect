import { describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { valueOp } from '@better-effect/zf-model';
import type { ExecError, GeneratorConfig } from '@better-effect/zf-model';
import type { CommitFacts, Exec, ExecOutput, GateExecutor } from '@better-effect/zf-ports';
import { FAKE_SNAPSHOT, FAKE_TREE, SAMPLE_ISSUE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { EarlyTreeAsk, FinishDeps } from '../src/finish-types.ts';

const BASE = 'b'.repeat(40);
const AFTER = 'c'.repeat(40);
const OTHER = 'f'.repeat(40);
const EARLY = '/work/early';
const MESSAGE = 'Edit the scope';
const REPORT = 'packages/kernel/etc/kernel.api.md';
const SOURCE = ' M packages/kernel/src/scope.ts';
const WRITE = ['pnpm', 'nx', 'run', 'kernel:api-report-write'];
const GENERATORS: readonly GeneratorConfig[] = [
  { when: '^packages/([a-z-]+)/src/', writes: 'packages/$1/etc/$1.api.md', command: WRITE },
];
const GATES = ['clean-tree', 'has-commits', 'vocabulary'];
const GENERATE_MS = 400;

interface Script {
  readonly off?: boolean;
  readonly place?: Op<string | undefined>;
  readonly committed?: CommitFacts;
  readonly generators?: readonly GeneratorConfig[];
  readonly localGates?: readonly string[];
  readonly skip?: readonly string[];
  readonly runner?: string | null;
  readonly operation?: string;
  readonly reuse?: FinishDeps['gating']['reuse'];
  readonly failSnapshot?: boolean;
  readonly gateFails?: boolean;
  readonly executor?: GateExecutor;
}

interface Told {
  readonly bench: FinishBench;
  readonly asks: readonly EarlyTreeAsk[];
  readonly drops: readonly unknown[];
  readonly gateRuns: () => readonly string[];
}

function seedOf(script: Script): FinishSeed {
  return {
    state: 'green',
    git: {
      head: BASE,
      status: [SOURCE],
      ...(script.operation === undefined ? {} : { operation: script.operation }),
      ...(script.committed === undefined ? {} : { commitFacts: { [AFTER]: script.committed } }),
    },
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input' },
    localGates: { green: script.localGates ?? GATES },
    ...(script.runner === null ? {} : { runner: script.runner ?? 'runner-1' }),
    rules: [
      { match: WRITE },
      ...(script.gateFails === true
        ? [
            {
              match: ['pnpm', 'nx', 'run-many'],
              output: { code: 1, stdout: 'Failed tasks:\n\n- tools:vocabulary' },
            },
          ]
        : []),
      { match: ['pnpm'] },
      { match: ['node'] },
    ],
  };
}

function gitOf(base: FinishBench, script: Script): FinishDeps['git'] {
  const { git } = base.deps;
  const committed = (): boolean => base.git.calls.some((call) => call.method === 'commitStaged');
  const headAt = (cwd: string): string => {
    if (cwd === EARLY) return FAKE_SNAPSHOT;
    return committed() ? AFTER : BASE;
  };
  if (script.failSnapshot === true) base.git.failNext('snapshotCommit', 'boom');
  return {
    ...git,
    status: (cwd) => valueOp(cwd === EARLY || committed() ? [] : [SOURCE]),
    head: (cwd) => valueOp(headAt(cwd)),
  };
}

async function finished(script: Script = {}): Promise<Told> {
  const seed = seedOf(script);
  const base = finishBench(seed);
  await prepareFiles(base, {
    ...seed,
    resultText: JSON.stringify({ ...base.input.result, change: { base: BASE, message: MESSAGE } }),
  });
  const asks: EarlyTreeAsk[] = [];
  const drops: unknown[] = [];
  const exec: Exec = (input) =>
    op<{ errors: ExecError }>('slow-generator')(async (ctx): Promise<ExecOutput> => {
      if (input.args.includes(WRITE.at(-1) ?? '')) await ctx.sleep(GENERATE_MS);
      return ctx.use(base.deps.exec(input));
    });
  const earlyTrees = {
    skip: script.skip ?? [],
    make: (ask: EarlyTreeAsk) => {
      asks.push(ask);
      return script.place ?? valueOp(EARLY);
    },
    drop: (ask: unknown) =>
      op('test-drop')(async () => {
        drops.push(ask);
        return Promise.resolve();
      }),
  };
  const bench: FinishBench = {
    ...base,
    deps: {
      ...base.deps,
      exec,
      generators: script.generators ?? GENERATORS,
      exists: (file) => async () => Promise.resolve(ok(file === `${WORKTREE}/${REPORT}`)),
      git: gitOf(base, script),
      gating: {
        ...base.deps.gating,
        ...(script.reuse === undefined ? {} : { reuse: script.reuse }),
        ...(script.executor === undefined ? {} : { executor: script.executor }),
        ...(script.off === true ? {} : { earlyTrees }),
      },
    },
  };
  await runFinish(bench);
  const gateRuns = (): readonly string[] =>
    base.exec.calls.flatMap((call) =>
      call.logFile?.endsWith('-vocabulary.log') === true ? [call.cwd ?? ''] : [],
    );
  return { bench, asks, drops, gateRuns };
}

function eventsOf(bench: FinishBench): readonly string[] {
  return bench.log.events.map((event) => event.event);
}

function methodsOf(bench: FinishBench): readonly string[] {
  return bench.git.calls.map((call) => call.method);
}

describe('the early gates of a finish: unit tests generated from this BDD description: Given a session that handed in an edit, When a generator runs before the commit and the key earlyGates is on, Then the gates run beside it on a snapshot of the staged files and the finish takes their pass for the same tree (FEG-01), a commit with another tree discards them and the gate runs on the commit (FEG-02), with the key off nothing changes (FEG-03), no generator, no gate that can start, no fingerprint, a pass cache that is off, a merge in progress and a refused snapshot start nothing (FEG-04), a tree that is not ready is stopped and not waited for (FEG-05), an early gate that fails sends no follow-up of its own (FEG-06), the jobs of the early run have their own owner in the queue (FEG-07), and the tree goes after the finish, also after a failed gate (FEG-08), and the early run never asks the executor of CI (FEG-09)', () => {
  it('[FEG-01] the gate runs once, in the early tree, and its pass counts for the commit with the same tree (valid)', async () => {
    const { bench, asks, gateRuns } = await finished();
    expect(gateRuns()).toStrictEqual([EARLY]);
    expect(eventsOf(bench)).toContain('gate-pass-early');
    expect(bench.followUps.map((sent) => sent.kind)).toStrictEqual(['verified']);
    expect(asks).toMatchObject([
      {
        issue: SAMPLE_ISSUE,
        sha: FAKE_SNAPSHOT,
        from: WORKTREE,
        runDir: `${SAMPLE_RUN_DIR}/early`,
      },
    ]);
    const methods = methodsOf(bench);
    expect(methods.indexOf('stagePaths')).toBeLessThan(methods.indexOf('snapshotCommit'));
    expect(methods.indexOf('snapshotCommit')).toBeLessThan(methods.indexOf('commitStaged'));
    const started = bench.log.events.find((event) => event.event === 'early-gates-started');
    expect(started?.detail).toMatchObject({ tree: FAKE_TREE, gates: ['vocabulary'] });
  });

  it('[FEG-02] a commit with another tree, as after a generator that wrote a file, discards the early pass and the gate runs on the commit (invalid)', async () => {
    const committed = { sha: AFTER, tree: OTHER, parents: [BASE], message: MESSAGE };
    const { bench, gateRuns } = await finished({ committed });
    expect(gateRuns()).toStrictEqual([EARLY, WORKTREE]);
    expect(eventsOf(bench)).toContain('early-gates-discarded');
    expect(eventsOf(bench)).not.toContain('gate-pass-early');
    expect(bench.followUps.map((sent) => sent.kind)).toStrictEqual(['verified']);
  });

  it('[FEG-03] with the key off no snapshot is made and the gate runs after the commit (valid)', async () => {
    const { bench, asks, gateRuns } = await finished({ off: true });
    expect(gateRuns()).toStrictEqual([WORKTREE]);
    expect(methodsOf(bench)).not.toContain('snapshotCommit');
    expect(asks).toStrictEqual([]);
    expect(eventsOf(bench).filter((name) => name.startsWith('early-'))).toStrictEqual([]);
    expect(bench.later.filter((each) => each.key.startsWith('early-tree:'))).toStrictEqual([]);
  });

  it('[FEG-04] nothing starts with no generator, no gate that can start, no fingerprint, no pass cache, a merge in progress or a refused snapshot (invalid, exceptional)', async () => {
    const scripts: readonly Script[] = [
      { generators: [] },
      { localGates: ['clean-tree', 'has-commits'] },
      { skip: ['vocabulary'] },
      { runner: null },
      { reuse: { key: 'off', ignores: {} } },
      { operation: 'MERGE_HEAD' },
      { failSnapshot: true },
    ];
    for (const script of scripts) {
      const { bench, asks, gateRuns } = await finished(script);
      expect(asks).toStrictEqual([]);
      expect(eventsOf(bench)).not.toContain('early-gates-started');
      expect(gateRuns()).not.toContain(EARLY);
      expect(bench.followUps.map((sent) => sent.kind)).toStrictEqual(['verified']);
    }
  });

  it('[FEG-05] a tree that is not ready at the commit is stopped, and the finish does not wait for it (exceptional)', async () => {
    let cut = false;
    const place = op('endless-place')(async (ctx): Promise<string | undefined> => {
      try {
        await ctx.sleep(600_000);
        return EARLY;
      } finally {
        cut = ctx.signal.aborted;
      }
    });
    const { bench, gateRuns } = await finished({ place });
    expect(cut).toBe(true);
    expect(gateRuns()).toStrictEqual([WORKTREE]);
    expect(bench.followUps.map((sent) => sent.kind)).toStrictEqual(['verified']);
  });

  it('[FEG-06] a gate that fails early runs again on the commit, and the session gets one follow-up, with the log of the second run (invalid)', async () => {
    const { bench, gateRuns } = await finished({ gateFails: true });
    expect(gateRuns()).toStrictEqual([EARLY, WORKTREE]);
    expect(bench.followUps.map((sent) => sent.kind)).toStrictEqual(['gate']);
    const logs = bench.followUps.flatMap(
      (sent) => sent.gate?.findings.flatMap((found) => found.logs) ?? [],
    );
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.some((file) => file.includes('/early/'))).toBe(false);
  });

  it('[FEG-07] the jobs of the early run belong to another owner of the queue and run beside the generator (valid)', async () => {
    const { bench } = await finished();
    const early = bench.queued.filter((request) => request.slot.startsWith('early:'));
    expect(early).toMatchObject([{ kind: 'gate', gate: 'vocabulary', beside: true }]);
    expect(bench.queued.filter((request) => request.kind === 'upkeep')).toMatchObject([
      { slot: bench.input.slot },
    ]);
  });

  it('[FEG-08] the tree is removed after the finish, once, also when a gate failed (valid, exceptional)', async () => {
    for (const script of [{}, { gateFails: true }]) {
      const { bench, drops } = await finished(script);
      expect(drops).toStrictEqual([]);
      const later = bench.later.filter((each) => each.key.startsWith('early-tree:'));
      expect(later).toHaveLength(1);
      for (const each of later) await run(each.work);
      expect(drops).toStrictEqual([{ slot: bench.input.slot, sha: FAKE_SNAPSHOT }]);
    }
  });

  it('[FEG-09] the early run asks no executor, and the gate of the commit asks it when no early pass counts (valid, invalid)', async () => {
    const asked: string[] = [];
    const executor: GateExecutor = {
      run: (ask) => {
        asked.push(ask.gate);
        return valueOp({ kind: 'not-asked' });
      },
      close: () => valueOp(undefined),
    };
    const used = await finished({ executor });
    expect(used.gateRuns()).toStrictEqual([EARLY]);
    expect(asked).toStrictEqual([]);
    const committed = { sha: AFTER, tree: OTHER, parents: [BASE], message: MESSAGE };
    await finished({ executor, committed });
    expect(asked).toStrictEqual(['vocabulary']);
  });
});
