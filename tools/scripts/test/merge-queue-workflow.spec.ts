import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { expandInputs, watches } from './support/nx-input-coverage.ts';
import { entryOf, linesOf, stepHolding } from './support/pr-frozen.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const WORKFLOW_FILE = '.github/workflows/merge-queue.yml';
const PROJECT_FILE = 'tools/project.json';
const PACKAGE_FILE = 'package.json';
const STEP_NAME = 'Code verdict on every queued pull request';
const COMMAND = 'node --conditions=@better-effect/source tools/scripts/run-queue-verdict.ts';
const SETUP_ACTION = 'uses: ./.github/actions/setup';
const AGGREGATOR_JOB = 'ci';
const VERDICT_JOB = 'verdict';
const JOB_TIMEOUT = 45;
const WORK_JOBS: readonly string[] = [
  'verdict',
  'static',
  'unit',
  'cli-test',
  'cli-e2e',
  'tools-test',
  'gates',
];
const SHARED_TARGETS: readonly string[] = [
  'lint',
  'typecheck',
  'build',
  'size',
  'dist-scan',
  'api-report',
  'test',
  'e2e',
];

function readJson(relative: string): unknown {
  return JSON.parse(readFileSync(path.join(ROOT, relative), 'utf8'));
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

type Json = Readonly<Record<string, unknown>>;

function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordOf(value: unknown): Json {
  return isJson(value) ? value : {};
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value.map((entry: unknown) => entry) : [];
}

function workflowLines(): readonly string[] {
  return linesOf(readFileSync(path.join(ROOT, WORKFLOW_FILE), 'utf8'));
}

function jobIds(): readonly string[] {
  const lines = workflowLines();
  const start = lines.findIndex((line) => /^jobs:\s*$/u.test(line));
  return lines
    .slice(start + 1)
    .map((line) => /^ {2}([\w-]+):\s*$/u.exec(line)?.[1] ?? '')
    .filter((id) => id !== '');
}

function jobLines(id: string): readonly string[] {
  return entryOf(workflowLines(), new RegExp(`^ {2}${id}:\\s*$`, 'u'));
}

function commandsOf(id: string): readonly string[] {
  return jobLines(id)
    .map((line) => /^\s*run:\s*(pnpm nx .+)$/u.exec(line)?.[1] ?? '')
    .filter((command) => command !== '');
}

function checkTargets(): readonly string[] {
  const check = String(field(field(readJson(PACKAGE_FILE), 'scripts'), 'check'));
  return /\bnx run-many -t ([\w,:-]+)/u.exec(check)?.[1]?.split(',') ?? [];
}

function targetsOf(commands: readonly string[]): readonly string[] {
  const named = commands.flatMap((command) => {
    const many = /^pnpm nx run-many -t ([\w,-]+)/u.exec(command)?.[1];
    const one = /^pnpm nx run [\w-]+:([\w-]+)/u.exec(command)?.[1];
    if (many !== undefined) return many.split(',');
    return one === undefined ? [] : [one];
  });
  return [...new Set(named)].toSorted();
}

function projectsOf(command: string): readonly string[] {
  return (/ -p ([\w,-]+)/u.exec(command)?.[1] ?? '').split(',');
}

describe('merge-queue workflow', () => {
  it('[QV-21] the queue-verdict target is uncached, runs the entry point and stays out of pnpm check', () => {
    const targets = field(readJson(PROJECT_FILE), 'targets');
    const queueVerdict = field(targets, 'queue-verdict');
    expect(field(queueVerdict, 'cache')).toBe(false);
    expect(field(field(queueVerdict, 'options'), 'command')).toBe(COMMAND);
    const scripts = field(readJson(PACKAGE_FILE), 'scripts');
    expect(field(scripts, 'check')).not.toContain('queue-verdict');
  });

  it('[QV-22] the workflow permissions are read only, including pull requests and statuses', () => {
    const permissions = entryOf(workflowLines(), /^permissions:\s*$/u).map((line) => line.trim());
    expect(permissions).toContain('contents: read');
    expect(permissions).toContain('pull-requests: read');
    expect(permissions).toContain('statuses: read');
    expect(permissions.some((line) => line.includes(': write'))).toBe(false);
  });

  it('[QV-23] the verdict job runs the target with the group shas and token through env, after the shared setup', () => {
    const lines = jobLines('verdict');
    const step = stepHolding(lines, new RegExp(`^\\s*- name: ${STEP_NAME}\\s*$`, 'u'));
    const text = step.join('\n');
    expect(text).toContain('run: pnpm nx run tools:queue-verdict');
    expect(text).toContain('QUEUE_BASE_SHA: ${{ github.event.merge_group.base_sha }}');
    expect(text).toContain('QUEUE_HEAD_SHA: ${{ github.event.merge_group.head_sha }}');
    expect(text).toContain('GITHUB_TOKEN: ${{ github.token }}');
    expect(text).not.toMatch(/^\s*(?:- )?if:/mu);
    expect(text).not.toContain('continue-on-error');
    const run = step.find((line) => /^\s*(?:- )?run:/u.test(line)) ?? '';
    expect(run).not.toContain('${{');
    const setupAt = lines.findIndex((line) => line.includes(SETUP_ACTION));
    const verdictAt = lines.findIndex((line) => line.includes(`name: ${STEP_NAME}`));
    expect(setupAt).toBeGreaterThan(-1);
    expect(setupAt).toBeLessThan(verdictAt);
  });

  it('[MQ-01] every job checks out the full history and runs the shared setup before its commands', () => {
    const ids = jobIds().filter((id) => id !== AGGREGATOR_JOB);
    expect(ids).toStrictEqual(WORK_JOBS);
    for (const id of ids) {
      const lines = jobLines(id);
      const text = lines.join('\n');
      const checkoutAt = lines.findIndex((line) => line.includes('uses: actions/checkout@'));
      const setupAt = lines.findIndex((line) => line.includes(SETUP_ACTION));
      const firstRunAt = lines.findIndex((line) => /^\s*run:/u.test(line));
      expect(checkoutAt).toBeGreaterThan(-1);
      expect(setupAt).toBeGreaterThan(checkoutAt);
      expect(firstRunAt).toBeGreaterThan(setupAt);
      expect(text).toContain('fetch-depth: 0');
      expect(text).toContain('runs-on: ubuntu-24.04');
      expect(text).toContain(`timeout-minutes: ${String(JOB_TIMEOUT)}`);
      expect(text).not.toMatch(/^\s*(?:- )?if:/mu);
      expect(text).not.toContain('continue-on-error');
      expect(text).not.toContain('needs:');
    }
  });

  it('[MQ-02] the job named CI needs every other job, runs always and fails unless all succeeded', () => {
    const lines = jobLines(AGGREGATOR_JOB);
    const text = lines.join('\n');
    expect(text).toContain('name: CI');
    expect(text).toContain('if: ${{ always() }}');
    const needs = /^\s*needs:\s*\[([^\]]*)\]\s*$/mu.exec(text)?.[1] ?? '';
    expect(needs.split(',').map((id) => id.trim())).toStrictEqual(WORK_JOBS);
    expect(text).toContain("contains(needs.*.result, 'failure')");
    expect(text).toContain("contains(needs.*.result, 'cancelled')");
    expect(text).toContain('.result == "success"');
    expect(text).not.toContain('continue-on-error');
  });

  it('[MQ-03] the jobs run exactly the targets of pnpm check, and every one runs on every project', () => {
    const commands = WORK_JOBS.filter((id) => id !== VERDICT_JOB).flatMap(commandsOf);
    expect(targetsOf(commands)).toStrictEqual(checkTargets().toSorted());
    expect(
      commands.filter((command) => /\baffected\b|--affected|--base/u.test(command)),
    ).toStrictEqual([]);
    const manyRuns = commands.filter((command) => command.startsWith('pnpm nx run-many '));
    const scoped = manyRuns.filter((command) => command.includes(' -p '));
    expect(scoped.map(projectsOf)).toStrictEqual([['tools']]);
    const toolsTargets = (/-t ([\w,-]+)/u.exec(scoped[0] ?? '')?.[1] ?? '').split(',');
    expect(toolsTargets.toSorted()).toStrictEqual(
      checkTargets()
        .filter((target) => !SHARED_TARGETS.includes(target))
        .toSorted(),
    );
    const unscoped = manyRuns.filter((command) => !command.includes(' -p '));
    expect(unscoped.map((command) => /-t ([\w,-]+)/u.exec(command)?.[1] ?? '')).toStrictEqual([
      SHARED_TARGETS.filter((target) => target !== 'test' && target !== 'e2e').join(','),
      'test',
    ]);
    expect(commands).toContain(
      'pnpm nx run-many -t test --exclude=cli,tools --output-style=static',
    );
    expect(commands).toContain('pnpm nx run cli:test --output-style=static');
    expect(commands).toContain('pnpm nx run cli:e2e --output-style=static');
    expect(commands).toContain('pnpm nx run tools:test --output-style=static');
  });

  it('[MQ-04] [regression] a target dropped from a job, or one run on a subset of projects, is reported', () => {
    const complete = [
      'pnpm nx run-many -t lint,test --output-style=static',
      'pnpm nx run-many -t banned-words -p tools --output-style=static',
    ];
    expect(targetsOf(complete)).toStrictEqual(['banned-words', 'lint', 'test']);
    expect(targetsOf(complete.slice(1))).toStrictEqual(['banned-words']);
    expect(targetsOf(['echo "pnpm nx run-many -t lint"', 'pnpm nx run tools:test'])).toStrictEqual([
      'test',
    ]);
    expect(projectsOf('pnpm nx run-many -t banned-words -p tools,cli')).toStrictEqual([
      'tools',
      'cli',
    ]);
  });

  it('[MQ-05] the gates job passes the base and queue ref to pr-size through env', () => {
    const step = stepHolding(jobLines('gates'), /^\s*- name: Repository gates/u).join('\n');
    expect(step).toContain('PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}');
    expect(step).toContain('PR_SIZE_QUEUE_REF: ${{ github.event.merge_group.head_ref }}');
    expect(step).toContain('-p tools');
  });

  it('[MQ-06] the workflow runs on merge_group only, with one group per ref that is never cancelled', () => {
    const text = workflowLines().join('\n');
    expect(text).toMatch(/^on:\n {2}merge_group:\n {4}types: \[checks_requested\]$/mu);
    expect(text).toContain('group: merge-queue-${{ github.ref }}');
    expect(text).toContain('cancel-in-progress: false');
    expect(text).not.toContain('pull_request');
  });

  it('[QV-24] the tools test target watches the merge-queue workflow', () => {
    const project = readJson(PROJECT_FILE);
    const named: Json = {
      ...recordOf(field(readJson('nx.json'), 'namedInputs')),
      ...recordOf(field(project, 'namedInputs')),
    };
    const inputs = listOf(field(field(field(project, 'targets'), 'test-pr-process'), 'inputs'));
    const expanded = expandInputs(inputs, named);
    expect(watches(expanded, WORKFLOW_FILE)).toBe(true);
  });
});
