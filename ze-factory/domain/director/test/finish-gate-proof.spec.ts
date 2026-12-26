import { panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR, SAMPLE_SLOT, sampleResult } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import type { ResultEffect } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { FinishDeps } from '../src/finish-types.ts';
import { PROOF_SHAS, holdsClaim } from '../src/finish-gate-proof.ts';
import { heldOf } from '../src/finish-common.ts';

const BODY = 'bodies/0.md';
const NEW_BODY = 'bodies/1.md';
const BASE = 'b'.repeat(40);
const SHA = 'c'.repeat(40);
const PLAN = `# the plan\nBase: ${BASE}\n\n## How\n\n### packages/a/src/a.ts\n`;
const EFFECTS: readonly ResultEffect[] = [
  { kind: 'edit-issue-body', bodyFile: NEW_BODY },
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: BODY },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
];
const READY = 'PLAN READY round=1 planner=claude model=claude-sonnet-5-5';
const PATCH = 'diff --git a/packages/a/src/a.ts b/packages/a/src/a.ts\n+const a = 1;\n';
const TOKEN = `ghp_${'a1'.repeat(18)}`;
const LOG = 'inputs/target-runs/r1-1-a-test.log';
const RAN = '$ nx\nran on: a tree, with the patch of your request applied\nexit code: 0\n';
const ASKED = {
  ...sampleResult({
    outcome: 'needs-input',
    effects: [],
    requests: [{ kind: 'run-target', target: 'test', project: 'a', patch: PATCH }],
  }),
  releaseReason: undefined,
};
const PROCESS_LIST = '{"folders":[],"processPaths":["GUIDE.md"]}';
const MADE = { kind: 'made', sha: SHA, ours: BASE, theirs: undefined } as const;

type Commands = Partial<FinishDeps['commands']>;

interface Handed {
  readonly bench: FinishBench;
  readonly end: Awaited<ReturnType<typeof runFinish>>;
}

async function handedOff(
  commands: Commands,
  patch: {
    readonly git?: GitSeed;
    readonly asked?: boolean;
    readonly seed?: FinishSeed;
    readonly log?: string;
    readonly shas?: string;
    readonly deps?: (deps: FinishDeps) => Partial<FinishDeps>;
  } = {},
): Promise<Handed> {
  const seed: FinishSeed = {
    state: 'plan',
    effects: EFFECTS,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    git: { treeCommit: MADE, diff: PATCH, commits: 0, ...patch.git },
    ...patch.seed,
  };
  const made = finishBench(seed);
  const own = { ...made.deps, commands: { ...made.deps.commands, ...commands } };
  const deps = { ...own, ...patch.deps?.(own) };
  const bench = { ...made, deps };
  await prepareFiles(bench, seed, { [BODY]: READY, [NEW_BODY]: PLAN });
  if (patch.asked !== false) {
    const { runs } = bench.files;
    await run(runs.write(SAMPLE_RUN_DIR, 'result-1.json', JSON.stringify(ASKED)));
    await run(runs.write(SAMPLE_RUN_DIR, LOG, patch.log ?? RAN));
  }
  if (patch.shas !== undefined) {
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, PROOF_SHAS, patch.shas));
  }
  return { bench, end: await runFinish(bench) };
}

function pushesOf(bench: FinishBench) {
  return bench.git.calls.filter(
    (call) => call.method === 'createRemoteRef' && JSON.stringify(call.args).includes('zf-plan/'),
  );
}

function whyOf(bench: FinishBench): string {
  const found = bench.log.events.find((event) => event.event === 'plan-proof-not-published');
  return JSON.stringify(found?.detail ?? {});
}

function eventsOf(bench: FinishBench): readonly string[] {
  return bench.log.events
    .map((event) => event.event)
    .filter((name) => name.startsWith('plan-proof'));
}

const HANDED = { kind: 'finished', summary: { outcome: 'handed-off' } };

describe('the proof of a plan at its hand-off: unit tests generated from this BDD description: Given a plan run whose gates pass, When the key publishPlanProof is on, Then the best proof of the run folder is committed on the base of the plan and pushed to the branch of the run (FGP-01), with the key off nothing is pushed (FGP-02), and a run with no proof and a patch that does not apply are one event and never stop the hand-off (FGP-03, FGP-04), a secret in the report stops the push and not the hand-off (FGP-05), a run whose claim is released, taken, unread or out of time pushes nothing (FGP-06), a second hand-off of the run replaces only its own branch (FGP-07), and an unexpected fault is one event (FGP-08)', () => {
  it('[FGP-01] the proof is pushed to the branch of the issue and the run, and the plan is handed off (valid)', async () => {
    const { bench, end } = await handedOff({ publishPlanProof: true });
    expect(end).toMatchObject(HANDED);
    const pushes = pushesOf(bench);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]?.args[0]).toMatchObject({ sha: SHA });
    expect(JSON.stringify(pushes[0]?.args)).toContain(`zf-plan/issue-${String(SAMPLE_ISSUE)}/`);
    const ask = bench.git.calls.find((call) => call.method === 'treeCommit')?.args[0];
    expect(ask).toMatchObject({ ours: BASE, patch: PATCH });
    expect(eventsOf(bench)).toStrictEqual(['plan-proof-published']);
  });

  it('[FGP-02] with the key off nothing is committed and nothing is pushed (valid)', async () => {
    const { bench, end } = await handedOff({});
    expect(end).toMatchObject(HANDED);
    expect(bench.git.calls.some((call) => call.method === 'treeCommit')).toBe(false);
    expect(eventsOf(bench)).toStrictEqual([]);
  });

  it('[FGP-03] a run that sent no patch, and a patch that applies nowhere, are one event and the plan is handed off (invalid)', async () => {
    const bare = await handedOff({ publishPlanProof: true }, { asked: false });
    expect(bare.end).toMatchObject(HANDED);
    expect(eventsOf(bare.bench)).toStrictEqual(['plan-proof-not-published']);
    const git = { treeCommit: { kind: 'refused', why: 'patch failed' } } as const;
    const unfit = await handedOff({ publishPlanProof: true }, { git });
    expect(unfit.end).toMatchObject(HANDED);
    expect(eventsOf(unfit.bench)).toStrictEqual(['plan-proof-not-published']);
  });

  it('[FGP-04] a plan that a gate returns publishes nothing (exceptional)', async () => {
    const seed: FinishSeed = {
      closedFolders: 'config/closed.json',
      git: { treeCommit: MADE, files: { 'origin/main:config/closed.json': PROCESS_LIST } },
    };
    const made = finishBench({
      state: 'plan',
      effects: EFFECTS,
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
      ...seed,
    });
    const commands = { ...made.deps.commands, publishPlanProof: true };
    const bench = { ...made, deps: { ...made.deps, commands } };
    const process = PLAN.replace('packages/a/src/a.ts', 'GUIDE.md');
    await prepareFiles(bench, { effects: EFFECTS }, { [BODY]: READY, [NEW_BODY]: process });
    await runFinish(bench);
    expect(bench.followUps[0]?.lines.join(' ')).toContain('lists a process path: GUIDE.md');
    expect(eventsOf(bench)).toStrictEqual([]);
  });

  it('[FGP-05] a token in the log of the run stops the push, the event holds no token, and the plan is handed off (invalid)', async () => {
    const { bench, end } = await handedOff({ publishPlanProof: true }, { log: `${RAN}${TOKEN}\n` });
    expect(end).toMatchObject(HANDED);
    expect(whyOf(bench)).toContain('the report holds a GitHub token');
    expect(JSON.stringify(bench.log.events)).not.toContain(TOKEN);
    expect(pushesOf(bench)).toStrictEqual([]);
  });

  it('[FGP-06] the claim holds only for the newest live claim of this run with time left (valid, invalid, exceptional)', async () => {
    const holds = async (seed: FinishSeed, change?: (bench: FinishBench) => void) => {
      const bench = finishBench({ state: 'plan', ...seed });
      const held = heldOf(bench.deps, SAMPLE_SLOT);
      change?.(bench);
      if (held === undefined) return 'no run';
      const out = await run(holdsClaim(bench.deps, held));
      return out.kind === 'ok' ? out.value : out.kind;
    };
    expect(await holds({})).toBe(true);
    expect(await holds({ noClaim: true })).toBe(false);
    expect(await holds({ run: { leaseUntil: '2026-12-18T09:59:00Z' } })).toBe(false);
    expect(
      await holds({}, (bench) => {
        bench.tracker.failNext('comments', 'permission-denied');
      }),
    ).toBe(false);
  });

  it('[FGP-07] a branch of an earlier hand-off of the run is replaced, and one that the run did not make stays (valid, invalid)', async () => {
    const branch = `zf-plan/issue-${String(SAMPLE_ISSUE)}/octo-mbp-mbp-worker-1@20261218T100000Z`;
    const remote = { [`issue-${String(SAMPLE_ISSUE)}`]: BASE, main: BASE, [branch]: BASE };
    const on = { publishPlanProof: true };
    const own = await handedOff(on, { git: { remote }, shas: `${BASE}\n` });
    expect(eventsOf(own.bench)).toStrictEqual(['plan-proof-published']);
    const other = await handedOff(on, { git: { remote } });
    expect(other.end).toMatchObject(HANDED);
    expect(whyOf(other.bench)).toContain('this run did not make it');
  });

  it('[FGP-08] a fault that nobody expects in the publish is one event and the plan is handed off (exceptional)', async () => {
    const { bench, end } = await handedOff(
      { publishPlanProof: true },
      {
        deps: (deps) => ({
          git: { ...deps.git, treeCommit: () => panic(new Error('unexpected')) },
        }),
      },
    );
    expect(end).toMatchObject(HANDED);
    expect(whyOf(bench)).toContain('the publish ended with defect');
  });
});
