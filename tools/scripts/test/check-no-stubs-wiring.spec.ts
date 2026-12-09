import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { jsonAt, readRepo, readRepoJson } from './support/no-stubs-fixtures.ts';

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

function gatesSection(): readonly string[] {
  const lines = readRepo('docs/process.md').split('\n');
  const start = lines.indexOf('## Gates');
  if (start === -1) assert.fail('docs/process.md has no "## Gates" section');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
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
    expect(gates.find((line) => line.startsWith('| Merge queue'))).toContain(
      'STUBS=error pnpm check',
    );
    expect(lineStarting('docs/agent-guide/runbooks/green.md', '8. ')).toContain('STUBS=error');
    expect(readRepo('.github/workflows/ci.yml')).not.toContain('STUBS');
    expect(
      workflowStep('No notImplemented() stub remains (pnpm nx run-many -t no-stubs -p tools)'),
    ).toEqual(['run: pnpm nx run-many -t no-stubs -p tools --output-style=static']);
    const shared = jsonAt(readRepoJson('nx.json')['namedInputs'], 'namedInputs')['sharedGlobals'];
    expect(listAt(shared, 'sharedGlobals')).not.toContain(
      '{workspaceRoot}/tools/scripts/not-implemented.d.ts',
    );
    const inputs = listAt(jsonAt(tools['test'], 'targets.test')['inputs'], 'targets.test.inputs');
    expect(inputs).toEqual(
      expect.arrayContaining([
        'default',
        '^production',
        '{workspaceRoot}/packages/**/*',
        '{workspaceRoot}/docs/**/*',
        '{workspaceRoot}/pnpm-lock.yaml',
        '{workspaceRoot}/.changeset/**/*',
        '{workspaceRoot}/**/tsconfig*.json',
      ]),
    );
  });
});
