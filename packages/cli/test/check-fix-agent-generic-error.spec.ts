import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import type { PolishHarness, PolishRequest } from '../src/polish.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
  writeTree,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const AGENT_TEST_TIMEOUT_MS = 300_000;
const PACKAGE_TEXT = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});
const BARE_ERROR =
  "export function find(id: string): never {\n  throw new Error('not found');\n}\n";
const NAMED_ERROR = 'export const found = 1;\n';
const SOURCE_FILE = 'src/a.ts';
const TEST_FILE = 'src/a.spec.ts';
const RULE_LINE = `${SOURCE_FILE}:2: @better-effect/no-generic-error: `;
const EXPECTED_BATCH_LINE = `${RULE_LINE}A bare \`new Error(...)\` in app code has no name to recover by and no typed fields. Fix: Declare \`class X extends NamedError('X')<{ ... }> {}\` in the same file, under a short name that says what went wrong, and \`fail(new X(...))\`; \`new TypeError(...)\` / \`new AggregateError(...)\` stay allowed, and tests are exempt`;
const AGENT_ARGS: readonly string[] = ['--fix', '--yes', '--agent=claude'];

function git(dir: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
}

async function gitProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({
    'package.json': PACKAGE_TEXT,
    '.gitignore': 'be-check.jsonl\n',
    ...files,
  });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'fixture');
  git(dir, 'config', 'user.email', 'fixture@example.com');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'add', '--all');
  git(dir, 'commit', '-q', '-m', 'base');
  return dir;
}

async function pathWith(program: string): Promise<Record<string, string>> {
  return { PATH: await makeProject({ [program]: '' }) };
}

interface Scripted {
  readonly harness: PolishHarness;
  readonly requests: PolishRequest[];
}

function scriptedHarness(): Scripted {
  const requests: PolishRequest[] = [];
  const harness: PolishHarness = {
    name: 'claude-code',
    promptFile: 'built-in:scripted',
    promptHash: 'scripted',
    version: async () => Promise.resolve('1.0.0'),
    fix: async (request) => {
      requests.push(request);
      return writeTree(request.repo, { [SOURCE_FILE]: NAMED_ERROR });
    },
  };
  return { harness, requests };
}

async function runWith(files: Readonly<Record<string, string>>) {
  const dir = await gitProject(files);
  const { harness, requests } = scriptedHarness();
  const hooks = { harness, env: await pathWith('claude') };
  const outcome = await valueOfOp(
    runCheckCommand(AGENT_ARGS, await projectInfo(dir), realPorts, hooks),
  );
  return { dir, outcome, requests };
}

afterAll(cleanupProjects);

describe('check --fix hands a bare Error to the agent', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  it('[GE-01] the agent input holds the finding and a fix that names a short class in the same file', async () => {
    const { requests } = await runWith({ [SOURCE_FILE]: BARE_ERROR });
    expect(requests).toHaveLength(1);
    const batch = requests[0]?.batch ?? '';
    expect(batch).toContain(EXPECTED_BATCH_LINE);
  });

  it('[GE-02] [regression] a bare Error that the agent replaces is committed as one batch', async () => {
    const { dir, outcome } = await runWith({ [SOURCE_FILE]: BARE_ERROR });
    expect(outcome.exitCode, outcome.lines.join('\n')).toBe(0);
    expect(git(dir, 'log', '-1', '--format=%s').trim()).toBe(
      'check --fix agent batch 1: 1 to 0 findings',
    );
  });

  it('[GE-03] [regression] a bare Error in a test file is not handed to the agent', async () => {
    const { outcome, requests } = await runWith({ [TEST_FILE]: BARE_ERROR });
    expect(requests).toStrictEqual([]);
    expect(outcome.exitCode).toBe(0);
  });
});
