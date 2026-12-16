import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { expandInputs, watches } from './support/nx-input-coverage.ts';
import { entryOf, linesOf, stepHolding } from '../../../../tools/scripts/test/support/pr-frozen.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const WORKFLOW_DIRECTORY = '.github/workflows';
const WORKFLOW_FILE = `${WORKFLOW_DIRECTORY}/ci.yml`;
const PROJECT_FILE = 'tools/project.json';
const PACKAGE_FILE = 'package.json';
const STEP_NAME = 'Code verdict on every pull request of the run (pnpm nx run tools:queue-verdict)';
const STEP_PATTERN =
  /^\s*- name: Code verdict on every pull request of the run \(pnpm nx run tools:queue-verdict\)\s*$/u;
const COMMAND = 'nx run tools-queue-verdict:run';
const RUN_COMMAND =
  'node --conditions=@better-effect/source packages/tools/queue-verdict/src/main.ts';
const RUN_PROJECT_FILE = 'packages/tools/queue-verdict/project.json';
const SETUP_ACTION = 'uses: ./.github/actions/setup';
const AGGREGATOR_JOB = 'ci';
const VERDICT_JOB = 'verdict';
const EVENT_CONDITION =
  /github\.event_name|github\.event\.merge_group|github\.event\.pull_request/u;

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

function workflowLines(
  text = readFileSync(path.join(ROOT, WORKFLOW_FILE), 'utf8'),
): readonly string[] {
  return linesOf(text);
}

function jobIds(lines: readonly string[] = workflowLines()): readonly string[] {
  const start = lines.findIndex((line) => /^jobs:\s*$/u.test(line));
  return lines
    .slice(start + 1)
    .map((line) => /^ {2}([\w-]+):\s*$/u.exec(line)?.[1] ?? '')
    .filter((id) => id !== '');
}

function jobLines(id: string, lines: readonly string[] = workflowLines()): readonly string[] {
  return entryOf(lines, new RegExp(`^ {2}${id}:\\s*$`, 'u'));
}

function eventBoundJobs(lines: readonly string[]): readonly string[] {
  return jobIds(lines).filter((id) =>
    jobLines(id, lines).some((line) => /^\s*(?:- )?if:/u.test(line) && EVENT_CONDITION.test(line)),
  );
}

describe('CI workflow: one gate for pull requests and the merge queue', () => {
  it('[QV-21] the queue-verdict target is uncached, runs the entry point and stays out of pnpm check', () => {
    const targets = field(readJson(PROJECT_FILE), 'targets');
    const queueVerdict = field(targets, 'queue-verdict');
    expect(field(queueVerdict, 'cache')).toBe(false);
    expect(field(field(queueVerdict, 'options'), 'command')).toBe(COMMAND);
    const run = field(field(readJson(RUN_PROJECT_FILE), 'targets'), 'run');
    expect(field(run, 'cache')).toBe(false);
    expect(field(field(run, 'options'), 'command')).toBe(RUN_COMMAND);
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

  it('[QV-23] the verdict job runs the target with the group shas, the pull request number and the token through env, after the shared setup', () => {
    const lines = jobLines(VERDICT_JOB);
    const step = stepHolding(lines, STEP_PATTERN);
    const text = step.join('\n');
    expect(text).toContain('run: pnpm nx run tools:queue-verdict');
    expect(text).toContain('QUEUE_BASE_SHA: ${{ github.event.merge_group.base_sha }}');
    expect(text).toContain('QUEUE_HEAD_SHA: ${{ github.event.merge_group.head_sha }}');
    expect(text).toContain('VERDICT_PR_NUMBER: ${{ github.event.pull_request.number }}');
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

  it('[MQ-01] the workflow runs on pull requests and merge groups, and no job or step depends on the event', () => {
    const lines = workflowLines();
    const text = lines.join('\n');
    expect(text).toMatch(
      /^on:\n {2}pull_request:\n {4}branches: \[main\]\n {2}merge_group:\n {4}types: \[checks_requested\]$/mu,
    );
    expect(eventBoundJobs(lines)).toStrictEqual([]);
    const conditions = lines.filter((line) => /^\s*(?:- )?if:/u.test(line));
    expect(conditions.map((line) => line.trim())).toStrictEqual(['if: ${{ always() }}']);
  });

  it('[MQ-02] the job named CI needs every other job, the verdict job included, runs always and fails unless all succeeded', () => {
    const text = jobLines(AGGREGATOR_JOB).join('\n');
    expect(text).toContain('name: CI');
    expect(text).toContain('if: ${{ always() }}');
    const needs = /^\s*needs:\s*\[([^\]]*)\]\s*$/mu.exec(text)?.[1] ?? '';
    expect(needs.split(',').map((id) => id.trim())).toStrictEqual(
      jobIds().filter((id) => id !== AGGREGATOR_JOB),
    );
    expect(needs).toContain(VERDICT_JOB);
    expect(text).toContain("contains(needs.*.result, 'failure')");
    expect(text).toContain("contains(needs.*.result, 'cancelled')");
    expect(text).toContain('.result == "success"');
  });

  it('[MQ-03] no other workflow file runs on merge groups', () => {
    const files = readdirSync(path.join(ROOT, WORKFLOW_DIRECTORY)).filter((name) =>
      /\.ya?ml$/u.test(name),
    );
    const queued = files.filter((name) =>
      readFileSync(path.join(ROOT, WORKFLOW_DIRECTORY, name), 'utf8').includes('merge_group:'),
    );
    expect(queued).toStrictEqual(['ci.yml']);
  });

  it('[MQ-04] [regression] a job that runs on one event only is reported', () => {
    const sample = [
      'jobs:',
      '  verdict:',
      '    name: Verdict',
      "    if: github.event_name == 'merge_group'",
      '  static:',
      '    name: Static checks',
      '  ci:',
      '    if: ${{ always() }}',
    ].join('\n');
    expect(eventBoundJobs(workflowLines(sample))).toStrictEqual(['verdict']);
  });

  it('[MQ-05] the gates job passes the pull request number, and the base and queue ref, to pr-size through env', () => {
    const step = stepHolding(jobLines('gates'), /^\s*- name: Repository gates/u).join('\n');
    expect(step).toContain('PR_NUMBER: ${{ github.event.pull_request.number }}');
    expect(step).toContain('PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}');
    expect(step).toContain('PR_SIZE_QUEUE_REF: ${{ github.event.merge_group.head_ref }}');
    expect(step).toContain('-p tools');
  });

  it('[MQ-06] a pull request run is cancelled by a newer push, and a merge group run never is', () => {
    const text = workflowLines().join('\n');
    expect(text).toContain('group: ci-${{ github.event.pull_request.number || github.ref }}');
    expect(text).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  });

  it('[QV-24] the tools test target watches the CI workflow', () => {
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
