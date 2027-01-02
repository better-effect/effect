import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, rs } from '@rstest/core';
import type { Result } from '@better-effect/core';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';
import { main } from '../src/staged-checks.ts';
import type { Tools } from '../src/staged-checks.ts';

type GitResult = Result<{ readonly status: number; readonly output: string }, ScriptIoError>;

let queued: GitResult[] = [];

rs.mock('@better-effect/core', () => {
  const actual = rs.requireActual<object>('@better-effect/core');
  return {
    ...actual,
    run: async () => {
      const result = await Promise.resolve(queued.shift() ?? failure('test queue empty'));
      return result;
    },
  };
});

const ROOT = '/fixture';
const FILE = 'a.ts';
const SETTINGS = { lintScope: /^.+\.ts$/s, binFolder: 'bin' };
const CAPTURE = useConsoleCapture();
const temporary: string[] = [];
const ENTRY = path.resolve(import.meta.dirname, '../src/staged.ts');
const CONFIG = path.resolve(import.meta.dirname, '../../../../tools/config/hooks/hooks.json');

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

beforeEach(() => {
  queued = [];
  CAPTURE.errors.splice(0);
});

function ok(output = '', status = 0): GitResult {
  return { kind: 'ok', value: { status, output } };
}

function failure(message: string): GitResult {
  return { kind: 'failure', error: new ScriptIoError({ message }) };
}

function stopped(kind: 'defect' | 'aborted', value: unknown): GitResult {
  return kind === 'defect' ? { kind, defect: value } : { kind, reason: value };
}

function tools(overrides: Partial<Tools> = {}): Tools {
  const done = async () => {
    const result = await Promise.resolve({ kind: 'done' as const, status: 0 });
    return result;
  };
  return {
    format: done,
    formatText: async (_file, text) => {
      const result = await Promise.resolve({ kind: 'text' as const, text });
      return result;
    },
    oxlint: done,
    eslint: done,
    ...overrides,
  };
}

function queueFor(operation: string, result: GitResult): void {
  const selected = [ok(), ok(), ok()];
  if (operation === 'staged diff') selected[0] = result;
  else if (operation === 'unstaged diff') selected[1] = result;
  else if (operation === 'deleted diff') selected[2] = result;
  queued = selected;
  if (operation === 'verify MERGE_HEAD') {
    queued.push(result);
  } else {
    queued.push(ok('', 1));
  }
  if (operation === 'diff against MERGE_HEAD') {
    queued[3] = ok('MERGE_HEAD\n', 0);
    queued.push(result);
  } else if (operation === 'add after formatting') {
    queued[0] = ok(`${FILE}\0`);
    queued.push(result);
  } else if (operation === 'show staged blob') {
    queued[0] = ok(`${FILE}\0`);
    queued[1] = ok(`${FILE}\0`);
    queued.push(result);
  }
}

const operations = [
  ['SGO-01', 'staged diff', 'defect'],
  ['SGO-02', 'staged diff', 'aborted'],
  ['SGO-03', 'unstaged diff', 'defect'],
  ['SGO-04', 'unstaged diff', 'aborted'],
  ['SGO-05', 'deleted diff', 'defect'],
  ['SGO-06', 'deleted diff', 'aborted'],
  ['SGO-07', 'verify MERGE_HEAD', 'defect'],
  ['SGO-08', 'verify MERGE_HEAD', 'aborted'],
  ['SGO-09', 'diff against MERGE_HEAD', 'defect'],
  ['SGO-10', 'diff against MERGE_HEAD', 'aborted'],
  ['SGO-11', 'add after formatting', 'defect'],
  ['SGO-12', 'add after formatting', 'aborted'],
  ['SGO-13', 'show staged blob', 'defect'],
  ['SGO-14', 'show staged blob', 'aborted'],
] as const;

describe('[staged-git-output] git defects and aborts keep their original values', () => {
  for (const [id, operation, kind] of operations) {
    it(`[${id}] ${operation} rethrows the original ${kind}`, async () => {
      const original = kind === 'defect' ? new RangeError(`${id} defect`) : { id, stopped: true };
      queueFor(operation, stopped(kind, original));
      const outcome = main([], ROOT, tools(), {}, SETTINGS);
      await expect(outcome).rejects.toBe(original);
      expect(CAPTURE.errors).toStrictEqual([]);
    });
  }

  it('[SGO-15] [regression] a Git launch failure remains setup status 2 with its exact message', async () => {
    queued = [failure('git: spawn ENOENT'), ok(), ok(), ok('', 1)];
    const status = await main([], ROOT, tools(), {}, SETTINGS);
    expect(status).toBe(2);
    expect(CAPTURE.errors).toStrictEqual(['staged-checks: git: spawn ENOENT']);
  });

  it('[SGO-16] [regression] a nonzero staged diff remains setup status 2 with its exact command message', async () => {
    queued = [ok('', 128), ok(), ok(), ok('', 1)];
    const status = await main([], ROOT, tools(), {}, SETTINGS);
    expect(status).toBe(2);
    expect(CAPTURE.errors).toStrictEqual([
      'staged-checks: git diff --name-only -z --no-renames --cached --diff-filter=ACMR: ended with status 128',
    ]);
  });

  it('[SGO-17] [regression] an unsuccessful MERGE_HEAD probe keeps the no-merge path', async () => {
    queued = [ok(), ok(), ok(), ok('', 1)];
    const status = await main([], ROOT, tools(), {}, SETTINGS);
    expect(status).toBe(0);
    expect(CAPTURE.errors).toStrictEqual([]);
  });

  it('[SGO-18] the real entry prints a Git defect once and exits 1', () => {
    const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'staged-git-output-')));
    temporary.push(folder);
    writeTree(folder, {
      'node_modules/.keep': '',
      'preload.mjs': `import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const original = childProcess.spawnSync;
childProcess.spawnSync = (command, ...args) => {
  if (command === 'git') {
    return { get error() { throw new RangeError('staged git probe'); } };
  }
  return original(command, ...args);
};
syncBuiltinESMExports();
`,
    });
    const ended = spawnSync(
      process.execPath,
      ['--conditions=@better-effect/source', '--import=./preload.mjs', ENTRY, '--config', CONFIG],
      { cwd: folder, encoding: 'utf8' },
    );
    expect(ended.status).toBe(1);
    expect(ended.stderr.match(/RangeError: staged git probe/g)?.length).toBe(1);
    expect(ended.stderr).toContain('preload.mjs');
    expect(ended.stderr).not.toContain('staged-checks:');
  });
});
