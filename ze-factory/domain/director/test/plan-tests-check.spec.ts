import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN_DIR, sampleResult } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import type { ResultEffect } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { FinishDeps } from '../src/finish-types.ts';
import { redPartOf } from '../src/plan-red-form.ts';
import { listedProjectsOf, plannedNewIdsOf } from '../src/plan-tests-check.ts';

const BODY = 'bodies/0.md';
const NEW_BODY = 'bodies/1.md';
const SHA = 'c'.repeat(40);
const PLAN = [
  '# the plan',
  `Base: ${'b'.repeat(40)}`,
  '## How',
  '### packages/a/src/a.ts',
  '### packages/a/src/deep/b.ts',
  '### packages/a/test/a.spec.ts (new)',
  '- [AAA-01] the case',
].join('\n');
const EFFECTS: readonly ResultEffect[] = [
  { kind: 'edit-issue-body', bodyFile: NEW_BODY },
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: BODY },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
];
const READY = 'PLAN READY round=1 planner=claude model=claude-sonnet-5-5';
const STUB = 'diff --git a/x.ts b/x.ts\n+  return notImplemented();\n+[AAA-01]\n';
const RAN = '$ nx\nran on: a tree, with the patch of your request applied\nexit code: 0\n';
const TEST = { targets: { test: {} } };
const GRAPH = JSON.stringify({
  nodes: {
    a: { data: { root: 'packages/a', ...TEST } },
    deep: { data: { root: 'packages/a/src/deep', ...TEST } },
    docs: { data: { root: 'docs' } },
  },
});
const GRAPH_AT = `${SAMPLE_MAIN_CLONE}/.nx/workspace-data/project-graph.json`;
const LOGIC = 'red-scope: x.ts:1 holds logic in a RED stub.';

interface Asked {
  readonly projects?: readonly string[];
  readonly graph?: string | null;
  readonly rules?: FinishSeed['rules'];
  readonly git?: GitSeed;
}

async function handedOff(
  mode: NonNullable<FinishDeps['commands']['planRunOnRecord']>,
  asked: Asked = {},
): Promise<{ readonly bench: FinishBench; readonly end: Awaited<ReturnType<typeof runFinish>> }> {
  const graph = asked.graph === undefined ? GRAPH : asked.graph;
  const seed: FinishSeed = {
    state: 'plan',
    effects: EFFECTS,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    git: {
      treeCommit: { kind: 'made', sha: SHA, ours: SHA, theirs: undefined },
      ...asked.git,
    },
    rules: [
      ...(asked.rules ?? []),
      { match: ['node', '--conditions=@better-effect/source', 'red-scope.ts'] },
    ],
    ...(graph === null ? {} : { texts: { [GRAPH_AT]: graph } }),
  };
  const made = finishBench(seed);
  const commands = { ...made.deps.commands, planRunOnRecord: mode };
  const bench = { ...made, deps: { ...made.deps, commands } };
  await prepareFiles(bench, seed, { [BODY]: READY, [NEW_BODY]: PLAN });
  const projects = asked.projects ?? [];
  const requests = projects.map((project) => ({
    kind: 'run-target' as const,
    target: 'test' as const,
    project,
    patch: STUB,
  }));
  const result = {
    ...sampleResult({
      outcome: 'needs-input',
      effects: [],
      requests,
    }),
    releaseReason: undefined,
  };
  const { runs } = bench.files;
  if (projects.length > 0) {
    await run(runs.write(SAMPLE_RUN_DIR, 'result-1.json', JSON.stringify(result)));
  }
  for (const [at, project] of projects.entries()) {
    const name = `inputs/target-runs/r1-${String(at + 1)}-${project}-test.log`;
    await run(runs.write(SAMPLE_RUN_DIR, name, RAN));
  }
  return { bench, end: await runFinish(bench) };
}

function linesOf(bench: FinishBench): string {
  return bench.followUps.flatMap((each) => each.lines).join('\n');
}

const HANDED = { kind: 'finished', summary: { outcome: 'handed-off' } };
const REFUSING = [
  {
    match: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
    output: { code: 1, stdout: LOGIC },
  },
];

describe('the runs that a plan has on record: unit tests generated from this BDD description: Given a plan hand-off and the reports of its run folder, When the key planRunOnRecord is note or refuse, Then a plan with a patched test report of each project of a listed source file goes on (PTC-01), a missing one is a note or a follow-up by the mode and nothing with the key off (PTC-02, PTC-03), a graph that cannot be read is a note (PTC-04), the nearest project owns a file and the new cases of the plan are found (PTC-05, PTC-06), and the RED part of the plan that red-scope refuses is one follow-up before the hand-off (PTC-07, PTC-08)', () => {
  it('[PTC-01] a plan with a patched test report of each project is handed off, also in the mode refuse (valid)', async () => {
    const { bench, end } = await handedOff('refuse', { projects: ['a', 'deep'] });
    expect(end).toMatchObject(HANDED);
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[PTC-02] a project with no report is a follow-up that names it in the mode refuse (invalid)', async () => {
    const { bench } = await handedOff('refuse', { projects: ['a'] });
    expect(bench.followUps).toHaveLength(1);
    expect(linesOf(bench)).toContain('for the project of a listed source file: deep.');
  });

  it('[PTC-03] the mode note lets the plan go, and the mode off reads no graph and runs no tool (valid)', async () => {
    const noted = await handedOff('note');
    expect(noted.end).toMatchObject(HANDED);
    expect(noted.bench.followUps).toStrictEqual([]);
    const off = await handedOff('off', { projects: ['a'], rules: REFUSING });
    expect(off.end).toMatchObject(HANDED);
    expect(off.bench.exec.calls.some((call) => call.args.includes('red-scope.ts'))).toBe(false);
  });

  it('[PTC-04] a graph that is not there refuses nothing (exceptional)', async () => {
    for (const graph of [null, '{']) {
      expect((await handedOff('refuse', { graph })).end).toMatchObject(HANDED);
    }
  });

  it('[PTC-05] the nearest root owns a file, and a file of no project gives none (valid, invalid)', () => {
    const roots = new Map([
      ['a', 'packages/a'],
      ['deep', 'packages/a/src/deep'],
    ]);
    const files = ['packages/a/src/deep/b.ts', 'packages/ab/x.ts', 'README.md'];
    expect(listedProjectsOf(files, roots)).toStrictEqual(['deep']);
    expect(listedProjectsOf([], roots)).toStrictEqual([]);
  });

  it('[PTC-06] the ids of a new spec and of a line with the word new are planned, and an old id is not (valid, invalid)', () => {
    const more = `${PLAN}\n## Tests\nThe new case [BBB-2] and\nthe old [CCC-03].\nnew [not an id]`;
    expect(plannedNewIdsOf(more)).toStrictEqual(['AAA-01', 'BBB-2']);
    expect(plannedNewIdsOf('')).toStrictEqual([]);
  });

  it('[PTC-07] a RED part that red-scope refuses is a follow-up that names the stub (invalid)', async () => {
    const { bench } = await handedOff('note', { projects: ['a', 'deep'], rules: REFUSING });
    expect(bench.followUps).toHaveLength(1);
    expect(linesOf(bench)).toContain('x.ts:1 holds logic in a RED stub.');
    const call = bench.exec.calls.find((each) => each.args.includes('red-scope.ts'));
    expect(call?.args.at(-1)).toBe(SHA);
  });

  it('[PTC-08] a run with no RED part and a RED part that does not apply run no tool (valid, exceptional)', async () => {
    expect(redPartOf(['+const a = 1;', '-notImplemented()'])).toBeUndefined();
    expect(redPartOf([STUB, '+const a = 1;'])).toBe(STUB);
    const git: GitSeed = { treeCommit: { kind: 'refused', why: 'x' } };
    const unfit = await handedOff('note', { projects: ['a', 'deep'], rules: REFUSING, git });
    expect(unfit.end).toMatchObject(HANDED);
    expect(unfit.bench.followUps).toStrictEqual([]);
  });
});
