import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  jsonAt,
  readRepo,
  readRepoJSON,
} from '@better-effect/tools-test-support/no-stubs-fixtures';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');

const CHECK_COMMAND =
  'node --conditions=@better-effect/source packages/tools/red-scope/src/main.ts --config tools/config/red-scope/red-scope.json';

const STEP_NAME = 'RED scope (pnpm nx run-many -t red-scope -p tools)';

const STEP_RUN = 'run: pnpm nx run-many -t red-scope -p tools --output-style=static';

const BODY_EXPRESSION = '${{ github.event.pull_request.body }}';

const TOKEN_EXPRESSION = '${{ github.token }}';

const GENERATED_FLAGS = 'linguist-generated=true generator=tool:nx gate=ci:sync:check';

function textAt(value: unknown, field: string): string {
  if (typeof value !== 'string') assert.fail(`${field} is no string`);
  return value;
}

function workflowStep(name: string): readonly string[] {
  const lines = readRepo(REPO_ROOT, '.github/workflows/ci.yml').split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  if (start === -1) assert.fail(`ci.yml has no step "${name}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim().startsWith('- '));
  return (end === -1 ? rest : rest.slice(0, end))
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

describe('tools/check-red-scope wiring', () => {
  it('[RW-01] the tools project has a red-scope target that runs the script, without cache (valid)', () => {
    const targets = jsonAt(readRepoJSON(REPO_ROOT, 'tools/project.json')['targets'], 'targets');
    expect(jsonAt(targets['red-scope'], 'targets.red-scope')).toMatchObject({
      executor: 'nx:run-commands',
      cache: false,
      options: {
        command: CHECK_COMMAND,
      },
    });
  });

  it('[RW-02] [regression] the check script of package.json lists red-scope and ci.yml has a step whose run line is exactly pnpm nx run-many -t red-scope -p tools --output-style=static (valid)', () => {
    const scripts = jsonAt(readRepoJSON(REPO_ROOT, 'package.json')['scripts'], 'scripts');
    const check = textAt(scripts['check'], 'scripts.check');
    expect(/\brun-many -t (\S+)/.exec(check)?.[1]?.split(',')).toContain('red-scope');
    expect(workflowStep(STEP_NAME).filter((line) => line.startsWith('run:'))).toEqual([STEP_RUN]);
  });

  it('[RW-03] [regression] that step gets PR_BODY through env only and no run line inlines github.event.pull_request.body (invalid)', () => {
    expect(workflowStep(STEP_NAME)).toContain(`PR_BODY: ${BODY_EXPRESSION}`);
    const inlined = readRepo(REPO_ROOT, '.github/workflows/ci.yml')
      .split('\n')
      .filter(
        (line) => line.trim().startsWith('run:') && line.includes('github.event.pull_request.body'),
      );
    expect(inlined).toEqual([]);
  });

  it('[RW-04] [regression] .gitattributes marks the sync-written tsconfig.lib.json files with generator tool:nx and gate ci:sync:check (valid)', () => {
    const lines = readRepo(REPO_ROOT, '.gitattributes').split('\n');
    expect(lines).toContain(`/tools/tsconfig.lib.json ${GENERATED_FLAGS}`);
    expect(lines).toContain(`/packages/*/tsconfig.lib.json ${GENERATED_FLAGS}`);
  });

  it('[RW-05] [regression] the RED scope step gets GITHUB_TOKEN through env from github.token and no run line inlines it (invalid)', () => {
    expect(workflowStep(STEP_NAME)).toContain(`GITHUB_TOKEN: ${TOKEN_EXPRESSION}`);
    const inlined = readRepo(REPO_ROOT, '.github/workflows/ci.yml')
      .split('\n')
      .filter((line) => line.trim().startsWith('run:') && /github\.token|GITHUB_TOKEN/u.test(line));
    expect(inlined).toEqual([]);
  });

  it('[RW-06] [regression] the workflow permissions list contents: read and issues: read and no write permission (valid)', () => {
    const lines = readRepo(REPO_ROOT, '.github/workflows/ci.yml').split('\n');
    const start = lines.findIndex((line) => /^permissions:\s*$/u.test(line));
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => line.trim() !== '' && !line.startsWith(' '));
    const block = (end === -1 ? rest : rest.slice(0, end))
      .map((line) => line.trim())
      .filter((line) => line !== '');
    expect(block).toContain('contents: read');
    expect(block).toContain('issues: read');
    expect(block.filter((line) => line.endsWith(': write'))).toEqual([]);
  });

  it('[RW-07] the root script red-scope runs the entry of the package with the config of this repository (valid)', () => {
    const scripts = jsonAt(readRepoJSON(REPO_ROOT, 'package.json')['scripts'], 'scripts');
    expect(scripts['red-scope']).toBe(CHECK_COMMAND);
  });
});
