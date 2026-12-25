import { describe, expect, it } from '@rstest/core';
import { gate, gateNamesOf, taskGraphText, whyOf } from './support/gate-bench.ts';
import type { Made, Setup } from './support/gate-bench.ts';
import { GRAPH, GRAPH_FILE, RSTEST_BIN, rerunRule } from './support/gate-logs.ts';

const SPEC = 'tools/scripts/test/doc-sample-agent-guide.spec.ts';
const INSIDE = 'scripts/test/doc-sample-agent-guide.spec.ts';
const E2E_SPEC = 'tools/scripts/test/sample.e2e.spec.ts';
const E2E_FILE = '/work/wt/tools/rstest.e2e.config.ts';
const GRAPH_CALL = ['pnpm', 'nx', 'run-many', '-t', 'test,e2e'];
const BUILD_CALL = ['pnpm', 'nx', 'run-many', '-t', 'build'];
const TARGETS = {
  'test-docs': 'rstest run scripts/test/doc-pages scripts/test/doc-sample',
  'test-release': 'rstest run scripts/test/pr-size',
};
const NEEDS = {
  'tools:test': ['tools:test-docs', 'tools:test-release'],
  'tools:test-docs': ['core:build', 'schema:build'],
  'tools:test-release': ['core:build', 'lint:build'],
};
const BY_CONFIG = taskGraphText(
  { test: 'rstest run', e2e: 'rstest run --config rstest.e2e.config.ts' },
  { 'tools:test': ['core:build'], 'tools:e2e': ['schema:build'] },
);
const UNREAD = 'gate-tool-fault: red-proof: Nx printed no task graph that the gate can read';
const FAILED = { code: 1, stdout: 'Failed tasks:\n\n- schema:build\n' };

function redOwn(graph: string, more: Partial<Setup> = {}): Setup {
  return {
    files: { [GRAPH_FILE]: GRAPH },
    git: { diff: `${SPEC}\n` },
    ...more,
    rules: [
      ...(more.rules ?? []),
      { match: GRAPH_CALL, output: { stdout: graph } },
      rerunRule([INSIDE], 'fail'),
    ],
    input: {
      state: 'red',
      expectedRedFailures: true,
      localGates: ['clean-tree', 'has-commits', 'red-proof'],
    },
  };
}

function buildsOf(made: Made): readonly string[] {
  const calls = made.exec.calls.filter((call) => call.args.includes('build'));
  return calls.map((call) => call.args.slice(1).join(' '));
}

function rstestRan(made: Made): boolean {
  return made.exec.calls.some((call) => call.args[0] === RSTEST_BIN);
}

describe('the builds of the gate red-proof', () => {
  it('[RPB-01] the builds of the target that runs the spec are made before the spec runs, and no build of another target (valid)', async () => {
    const { result, s } = await gate(redOwn(taskGraphText(TARGETS, NEEDS)));
    expect(result.kind).toBe('pass');
    expect(buildsOf(s)).toStrictEqual(['run-many -t build -p core,schema']);
    expect(gateNamesOf(s)).toStrictEqual(['red-proof-graph', 'red-proof-build-1', 'red-proof-1']);
  });

  it('[RPB-02] when no target names the spec, the builds of every test target of the project are made (valid)', async () => {
    const targets = { ...TARGETS, 'test-docs': 'node docs.ts' };
    const { s } = await gate(redOwn(taskGraphText(targets, NEEDS)));
    expect(buildsOf(s)).toStrictEqual(['run-many -t build -p core,schema,lint']);
  });

  it('[RPB-03] [regression] a test target with an empty dependency list runs the spec with no build (valid)', async () => {
    const plain = taskGraphText({ test: 'rstest run' }, { 'tools:test': [] });
    const { result, s } = await gate(redOwn(plain));
    expect(result.kind).toBe('pass');
    expect(buildsOf(s)).toStrictEqual([]);
  });

  it('[RPB-04] a failed build is a finding that names the task, and the spec does not run (invalid)', async () => {
    const rules = [{ match: BUILD_CALL, output: FAILED }];
    const { result, s } = await gate(redOwn(taskGraphText(TARGETS, NEEDS), { rules }));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    expect(whyOf(result)).toBe('The builds that the changed specs need failed: schema:build');
    expect(rstestRan(s)).toBe(false);
  });

  it('[RPB-05] an Nx that prints no task graph is a fault of the runner, and the spec does not run (exceptional)', async () => {
    const { result, s } = await gate(redOwn(''));
    expect(result).toStrictEqual({ kind: 'failed', cause: UNREAD });
    expect(rstestRan(s)).toBe(false);
  });

  it('[RPB-06] a build that ends at its time limit is a fault of the runner (exceptional)', async () => {
    const rules: Setup['rules'] = [{ match: BUILD_CALL, error: 'timeout' }];
    const { result, s } = await gate(redOwn(taskGraphText(TARGETS, NEEDS), { rules }));
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-tool-fault: red-proof:');
    expect(rstestRan(s)).toBe(false);
  });

  it('[RPB-07] text that Nx prints before the task graph does not hide the builds (valid)', async () => {
    const noisy = `\n NX   A warning with a { sign\n\n${taskGraphText(TARGETS, NEEDS)}`;
    const { s } = await gate(redOwn(noisy));
    expect(buildsOf(s)).toStrictEqual(['run-many -t build -p core,schema']);
  });

  it('[RPB-08] a RED that expects no failure gets the builds too (valid)', async () => {
    const made = redOwn(taskGraphText(TARGETS, NEEDS));
    const { s } = await gate({ ...made, input: { ...made.input, expectedRedFailures: false } });
    expect(buildsOf(s)).toStrictEqual(['run-many -t build -p core,schema']);
  });

  it('[RPB-09] a task graph whose dependencies have no id is a fault of the runner, not a spec with no build (exceptional)', async () => {
    const tasks = { tasks: { 'tools:test': {} }, dependencies: { 'tools:test': ['core:build'] } };
    const text = JSON.stringify({ graph: {}, tasks }, null, 2);
    const { result, s } = await gate(redOwn(text));
    expect(result).toStrictEqual({ kind: 'failed', cause: UNREAD });
    expect(rstestRan(s)).toBe(false);
  });

  it('[RPB-10] a unit spec gets the builds of the target with the default config, and no build of the e2e target (valid)', async () => {
    const { result, s } = await gate(redOwn(BY_CONFIG, { present: [E2E_FILE] }));
    expect(result.kind).toBe('pass');
    expect(buildsOf(s)).toStrictEqual(['run-many -t build -p core']);
  });

  it('[RPB-11] an e2e spec gets the builds of the target with the e2e config, and no build of the unit target (valid)', async () => {
    const { s } = await gate(
      redOwn(BY_CONFIG, { git: { diff: `${E2E_SPEC}\n` }, present: [E2E_FILE] }),
    );
    expect(buildsOf(s)).toStrictEqual(['run-many -t build -p schema']);
  });

  it('[RPB-12] a listed test task with no dependency entry is a fault of the runner, and nothing is built or run (exceptional)', async () => {
    const needs = { 'tools:test': ['tools:test-docs'], 'tools:test-release': ['core:build'] };
    const { result, s } = await gate(redOwn(taskGraphText(TARGETS, needs)));
    expect(result).toStrictEqual({ kind: 'failed', cause: UNREAD });
    expect(buildsOf(s)).toStrictEqual([]);
    expect(rstestRan(s)).toBe(false);
  });

  it('[RPB-13] a dependency id with no project or no target is a fault of the runner, and nothing is built or run (exceptional)', async () => {
    for (const ids of [['schema'], ['schema:'], [':build'], ['core:build', 'schema']]) {
      const text = taskGraphText({ test: 'rstest run' }, { 'tools:test': ids });
      const { result, s } = await gate(redOwn(text));
      expect(result).toStrictEqual({ kind: 'failed', cause: UNREAD });
      expect(buildsOf(s)).toStrictEqual([]);
      expect(rstestRan(s)).toBe(false);
    }
  });

  it('[RPB-14] a dependency id with a configuration is built with that configuration (valid)', async () => {
    const needs = { 'tools:test': ['schema:build:production'] };
    const { s } = await gate(redOwn(taskGraphText({ test: 'rstest run' }, needs)));
    expect(buildsOf(s)).toStrictEqual(['run-many -t build -c production -p schema']);
  });
});
