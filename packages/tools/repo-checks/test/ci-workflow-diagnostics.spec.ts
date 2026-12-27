import { describe, expect, it } from '@rstest/core';
import {
  AGGREGATOR_JOB,
  GATE_COMMANDS,
  SYNC_COMMAND,
  checkScript,
  commandList,
  gateScript,
  jobsOf,
  ownKeys,
  readRepoFile,
  sampleJob,
  sampleStep,
  setupSteps,
  stepsOf,
  under,
  valueOf,
  workflow,
} from './support/ci-workflow-test-support.ts';
import type { Step } from './support/ci-workflow-test-support.ts';

function reproductionOf(step: Step): string {
  const gate = gateScript(step);
  if (GATE_COMMANDS.includes(gate)) return gate;
  return (commandList(step.run)[0] ?? '').split(/\s+/).slice(0, 2).join(' ');
}

function unreproducible(
  text: string,
  skipJobs: readonly string[] = [],
  extra: readonly Step[] = [],
): readonly string[] {
  return [...stepsOf(text, skipJobs), ...extra]
    .filter((step) => step.run !== '')
    .filter((step) => !/pnpm|git|npm/.test(step.name) || !step.name.includes(reproductionOf(step)))
    .map((step) => step.name);
}

describe('[ci-workflow] CI workflow runs the pnpm check gates', () => {
  it('[CI-08] the one job has the name of the required check', () => {
    const jobs = jobsOf(workflow());
    const ids = ownKeys(jobs);
    const names = ids.map((id) => valueOf(under(jobs, id), 'name'));
    expect(names.filter((name) => name === 'CI')).toStrictEqual(['CI']);
    expect(valueOf(under(jobs, AGGREGATOR_JOB), 'name')).toBe('CI');
    expect(ids.at(-1)).toBe(AGGREGATOR_JOB);

    const aggregator = under(jobs, AGGREGATOR_JOB);
    const needs = valueOf(aggregator, 'needs');
    const others = ids.filter((id) => id !== AGGREGATOR_JOB);
    expect(others.length).toBeGreaterThan(1);
    expect(others.filter((id) => !needs.split(/[\s,[\]]+/).includes(id))).toStrictEqual([]);
    expect(valueOf(aggregator, 'if')).toBe('${{ always() }}');
    const script = stepsOf(workflow())
      .filter((step) => step.name === 'Every job succeeded')
      .flatMap((step) => step.lines)
      .join('\n');
    for (const word of ['toJSON(needs)', "'failure'", "'cancelled'", '.result == "success"']) {
      expect(script).toContain(word);
    }
  });

  it('[CI-09] the name of a failing step says how to reproduce it', () => {
    const text = workflow();
    expect(stepsOf(text).filter((step) => step.run !== '').length).toBeGreaterThan(0);
    expect(unreproducible(text, [AGGREGATOR_JOB], setupSteps())).toStrictEqual([]);

    const install = 'pnpm install --frozen-lockfile';
    const named = sampleJob([
      sampleStep(`Sync (${SYNC_COMMAND})`, [`${SYNC_COMMAND} --output-style=static`]),
      sampleStep(`Install (${install})`, [install]),
    ]);
    expect(unreproducible(named)).toStrictEqual([]);
    const vague = sampleJob([
      sampleStep('pnpm checks', [SYNC_COMMAND]),
      sampleStep('pnpm', [install]),
    ]);
    expect(unreproducible(vague)).toStrictEqual(['pnpm checks', 'pnpm']);
  });

  it('[CI-11] the release check is a root script outside pnpm check', () => {
    const manifest: unknown = JSON.parse(readRepoFile('package.json'));
    expect(manifest).toHaveProperty(
      ['scripts', 'release:check'],
      'nx run-many -t tested-reuse,release-record --output-style=static',
    );
    const project: unknown = JSON.parse(readRepoFile('tools/project.json'));
    expect(project).toHaveProperty(['targets', 'tested-reuse', 'cache'], false);
    expect(project).toHaveProperty(
      ['targets', 'tested-reuse', 'options', 'command'],
      'node tools/scripts/tested-reuse.ts',
    );
    const tool: unknown = JSON.parse(readRepoFile('packages/tools/release-version/project.json'));
    expect(tool).toHaveProperty(['targets', 'release-record', 'cache'], false);
    expect(checkScript()).not.toContain('tested-reuse');
    expect(checkScript()).not.toContain('release-record');
  });
});
