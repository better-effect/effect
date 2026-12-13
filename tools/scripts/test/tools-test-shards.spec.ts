import { describe, expect, it } from '@rstest/core';
import {
  jobsOf,
  ownKeys,
  readRepoFile,
  stepsOf,
  under,
  valueOf,
  workflow,
} from './support/ci-workflow-test-support.ts';

const JOB = 'tools-test';
const GROUP_PREFIX = 'test-';
const MATRIX_TARGETS = /^\s*targets:\s*(\S+)\s*$/;
const MATRIX_NAME = /^\s*-?\s*name:\s*(\S+)\s*$/;

interface Shard {
  readonly name: string;
  readonly targets: readonly string[];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function groupTargets(): readonly string[] {
  const project: unknown = JSON.parse(readRepoFile('tools/project.json'));
  const targets = isRecord(project) ? project['targets'] : undefined;
  return Object.keys(isRecord(targets) ? targets : {}).filter((name) =>
    name.startsWith(GROUP_PREFIX),
  );
}

function shardsOf(text: string): readonly Shard[] {
  const matrix = under(under(under(jobsOf(text), JOB), 'strategy'), 'matrix');
  const lines = under(matrix, 'include');
  const names = lines.flatMap((line) => MATRIX_NAME.exec(line)?.[1] ?? []);
  const lists = lines.flatMap((line) => MATRIX_TARGETS.exec(line)?.[1] ?? []);
  return names.map((name, index) => ({
    name,
    targets: (lists[index] ?? '').split(',').filter((target) => target !== ''),
  }));
}

function problemsOf(shards: readonly Shard[], known: readonly string[]): readonly string[] {
  const listed = shards.flatMap((shard) => shard.targets);
  const missing = known.filter((target) => !listed.includes(target));
  const unknown = [...new Set(listed.filter((target) => !known.includes(target)))];
  const repeated = [...new Set(listed.filter((target, index) => listed.indexOf(target) !== index))];
  return [
    ...missing.map((target) => `${target}: in no shard`),
    ...unknown.map((target) => `${target}: unknown target`),
    ...repeated.map((target) => `${target}: in more than one shard`),
    ...shards.filter((shard) => shard.targets.length === 0).map((shard) => `${shard.name}: empty`),
  ];
}

describe('[tools-test-shards] the tools tests run as parallel shards that together cover tools:test', () => {
  it('[TS-01] the shards of the workflow cover every test-* target of tools exactly once', () => {
    const known = groupTargets();
    const shards = shardsOf(workflow());
    expect(known.length).toBeGreaterThan(1);
    expect(shards.length).toBeGreaterThan(1);
    expect(problemsOf(shards, known)).toStrictEqual([]);
  });

  it('[TS-02] the tools:test aggregator depends on the same targets the shards run', () => {
    const project: unknown = JSON.parse(readRepoFile('tools/project.json'));
    const targets = isRecord(project) ? project['targets'] : undefined;
    const aggregator = isRecord(targets) ? targets['test'] : undefined;
    const dependsOn = isRecord(aggregator) ? aggregator['dependsOn'] : undefined;
    const listed: readonly unknown[] = Array.isArray(dependsOn) ? dependsOn : [];
    expect(listed.map(String).toSorted()).toStrictEqual(groupTargets().toSorted());
  });

  it('[TS-03] the job runs every shard, none stops the others, and the CI job needs the job', () => {
    const jobs = jobsOf(workflow());
    const job = under(jobs, JOB);
    expect(ownKeys(jobs)).toContain(JOB);
    expect(valueOf(under(job, 'strategy'), 'fail-fast')).toBe('false');
    expect(valueOf(job, 'if')).toBe('');
    expect(valueOf(under(jobs, 'ci'), 'needs').split(/[\s,[\]]+/)).toContain(JOB);
  });

  it('[TS-04] the shard step runs the targets of its own matrix entry and only when tools is affected', () => {
    const steps = stepsOf(workflow()).filter((step) => step.run.includes('"$TARGETS"'));
    expect(
      steps.map((step) => step.run.includes('nx run-many -t "$TARGETS" -p tools')),
    ).toStrictEqual([true]);
    expect(steps.flatMap((step) => step.lines).join('\n')).toContain(
      'TARGETS: ${{ matrix.targets }}',
    );
    expect(steps.flatMap((step) => step.run).join('\n')).toContain(`grep -q '"tools"'`);
  });

  it('[TS-05] a target in no shard, a repeated target and an unknown target are reported', () => {
    const known = ['test-a', 'test-b', 'test-c'];
    const shards: readonly Shard[] = [
      { name: 'one', targets: ['test-a', 'test-b'] },
      { name: 'two', targets: ['test-b', 'test-x'] },
    ];
    expect(problemsOf(shards, known)).toStrictEqual([
      'test-c: in no shard',
      'test-x: unknown target',
      'test-b: in more than one shard',
    ]);
  });

  it('[TS-06] a shard without targets and a workflow without a matrix are reported', () => {
    expect(problemsOf([{ name: 'idle', targets: [] }], [])).toStrictEqual(['idle: empty']);
    expect(shardsOf('jobs:\n  tools-test:\n    steps:\n      - run: echo')).toStrictEqual([]);
    expect(problemsOf([], ['test-a'])).toStrictEqual(['test-a: in no shard']);
  });
});
