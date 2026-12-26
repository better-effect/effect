import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR, sampleResult } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import type { ResultEffect } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { FinishDeps } from '../src/finish-types.ts';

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
  patch: { readonly git?: GitSeed; readonly asked?: boolean; readonly seed?: FinishSeed } = {},
): Promise<Handed> {
  const seed: FinishSeed = {
    state: 'plan',
    effects: EFFECTS,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    git: { treeCommit: MADE, ...patch.git },
    ...patch.seed,
  };
  const made = finishBench(seed);
  const deps = { ...made.deps, commands: { ...made.deps.commands, ...commands } };
  const bench = { ...made, deps };
  await prepareFiles(bench, seed, { [BODY]: READY, [NEW_BODY]: PLAN });
  if (patch.asked !== false) {
    const { runs } = bench.files;
    await run(runs.write(SAMPLE_RUN_DIR, 'result-1.json', JSON.stringify(ASKED)));
    await run(runs.write(SAMPLE_RUN_DIR, LOG, RAN));
  }
  return { bench, end: await runFinish(bench) };
}

function eventsOf(bench: FinishBench): readonly string[] {
  return bench.log.events
    .map((event) => event.event)
    .filter((name) => name.startsWith('plan-proof'));
}

const HANDED = { kind: 'finished', summary: { outcome: 'handed-off' } };

describe('the proof of a plan at its hand-off: unit tests generated from this BDD description: Given a plan run whose gates pass, When the key publishPlanProof is on, Then the best proof of the run folder is committed on the base of the plan and pushed to the branch of the run (FGP-01), with the key off nothing is pushed (FGP-02), and a run with no proof and a patch that does not apply are one event and never stop the hand-off (FGP-03, FGP-04)', () => {
  it('[FGP-01] the proof is pushed to the branch of the issue and the run, and the plan is handed off (valid)', async () => {
    const { bench, end } = await handedOff({ publishPlanProof: true });
    expect(end).toMatchObject(HANDED);
    const pushes = bench.git.shaPushes.filter((push) => push.branch.startsWith('zf-plan/'));
    expect(pushes).toHaveLength(1);
    expect(pushes[0]?.sha).toBe(SHA);
    expect(pushes[0]?.branch).toContain(`zf-plan/issue-${String(SAMPLE_ISSUE)}/`);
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
});
