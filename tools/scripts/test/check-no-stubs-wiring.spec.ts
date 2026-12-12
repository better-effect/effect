import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { jsonAt, readRepo, readRepoJson } from './support/no-stubs-fixtures.ts';
import { expandInputs, watches } from './support/nx-input-coverage.ts';

function listAt(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) assert.fail(`${field} is no list`);
  return value.map((entry: unknown) => entry);
}

function textAt(value: unknown, field: string): string {
  if (typeof value !== 'string') assert.fail(`${field} is no string`);
  return value;
}

function lineStarting(file: string, start: string): string {
  const found = readRepo(file)
    .split('\n')
    .find((line) => line.startsWith(start));
  if (found === undefined) assert.fail(`${file} has no line that starts with "${start}"`);
  return found;
}

const GATES_FILE = 'ai-sdlc/common-knowledge/gates/gates.md';
const CHECK_OWNER = 'test-frozen-gates';
const CHECK_FILTER = 'scripts/test/check-no-stubs';
const WATCHED_FILES: readonly string[] = [
  'packages/core/src/index.ts',
  'ai-sdlc/common-knowledge/gates/gates.md',
  'pnpm-lock.yaml',
  '.changeset/example.md',
  'tsconfig.base.json',
];

function namedInputs(): Readonly<Record<string, unknown>> {
  return {
    ...jsonAt(readRepoJson('nx.json')['namedInputs'], 'nx.json namedInputs'),
    ...jsonAt(readRepoJson('tools/project.json')['namedInputs'], 'tools namedInputs'),
  };
}

function gatesSection(): readonly string[] {
  const lines = readRepo(GATES_FILE).split('\n');
  const start = lines.indexOf('# Gates');
  if (start === -1) assert.fail(`${GATES_FILE} has no "# Gates" heading`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('# '));
  return end === -1 ? rest : rest.slice(0, end);
}

function workflowStep(name: string): readonly string[] {
  const lines = readRepo('.github/workflows/ci.yml').split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  if (start === -1) assert.fail(`ci.yml has no step "${name}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim().startsWith('- '));
  return (end === -1 ? rest : rest.slice(0, end))
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

describe('tools/check-no-stubs wiring', () => {
  it('[SC-09] the repository runs the check, warns in CI and fails at the two error places', () => {
    const tools = jsonAt(readRepoJson('tools/project.json')['targets'], 'targets');
    const target = jsonAt(tools['no-stubs'], 'targets.no-stubs');
    expect(target).toMatchObject({
      executor: 'nx:run-commands',
      cache: false,
      options: { command: 'node tools/scripts/check-no-stubs.ts' },
    });
    const scripts = jsonAt(readRepoJson('package.json')['scripts'], 'scripts');
    const check = textAt(scripts['check'], 'scripts.check');
    expect(/\brun-many -t (\S+)/.exec(check)?.[1]?.split(',')).toContain('no-stubs');
    expect(check).not.toContain('STUBS');
    const gates = gatesSection();
    const preflight = gates.find((line) => line.startsWith('pnpm nx affected -t'));
    expect(preflight).toBeDefined();
    expect(preflight).not.toContain('STUBS');
    expect(gates.find((line) => line.startsWith('STUBS=error '))).toContain('tools:no-stubs');
    expect(
      gates.find((line) => line.startsWith('  - What runs: the targets of the full')),
    ).toContain('STUBS=error pnpm check');
    expect(
      lineStarting('ai-sdlc/common-knowledge/commands/preflight.md', '- The stub check'),
    ).toContain('STUBS=error');
    expect(readRepo('.github/workflows/ci.yml')).not.toContain('STUBS');
    expect(
      workflowStep('No notImplemented() stub remains (pnpm nx run-many -t no-stubs -p tools)'),
    ).toEqual(['run: pnpm nx run-many -t no-stubs -p tools --output-style=static']);
    const shared = jsonAt(readRepoJson('nx.json')['namedInputs'], 'namedInputs')['sharedGlobals'];
    expect(listAt(shared, 'sharedGlobals')).not.toContain(
      '{workspaceRoot}/tools/scripts/not-implemented.d.ts',
    );
    const owner = jsonAt(tools[CHECK_OWNER], `targets.${CHECK_OWNER}`);
    expect(textAt(jsonAt(owner['options'], 'owner options')['command'], 'owner command')).toContain(
      CHECK_FILTER,
    );
    const inputs = expandInputs(listAt(owner['inputs'], 'owner inputs'), namedInputs());
    expect(WATCHED_FILES.filter((file) => !watches(inputs, file))).toStrictEqual([]);
  });
});
