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

  it('[QV-23] the verdict step runs the target with the group shas and token through env, after install and before the full gate', () => {
    const lines = workflowLines();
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
    const installAt = lines.findIndex((line) => line.includes('name: Install dependencies'));
    const verdictAt = lines.findIndex((line) => line.includes(`name: ${STEP_NAME}`));
    const gateAt = lines.findIndex((line) => line.includes('name: Full gate (pnpm check)'));
    expect(installAt).toBeLessThan(verdictAt);
    expect(verdictAt).toBeLessThan(gateAt);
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
