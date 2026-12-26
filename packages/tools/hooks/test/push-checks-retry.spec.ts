import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { err, ok } from '@better-effect/core';
import { afterAll, afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { EXIT_SETUP } from '@better-effect/tools-changed-files/exit-codes';
import { main, withSqliteRetry } from '../src/push-checks.ts';
import type { TeedRun, Tools } from '../src/push-checks.ts';
import type { Captured } from '../src/airlocks/hook-io.ts';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';

const SETTINGS = {
  base: 'origin/main',
  buildProject: 'lint',
  pushTargets: 'lint,typecheck',
  redScopeScript: 'scripts/check-red-scope.ts',
  redScopeConfig: 'config/red-scope.json',
};
const BUILD_COMMAND = 'pnpm nx run-many -t build -p lint --output-style=static';
const AFFECTED_COMMAND =
  'pnpm nx affected -t lint,typecheck --base=origin/main --output-style=static';
const RETRY_STEPS: readonly string[] = [BUILD_COMMAND, AFFECTED_COMMAND];
const BRANCH_PUSH = `refs/heads/feature ${'a'.repeat(40)} refs/heads/feature ${'b'.repeat(40)}\n`;
const SQLITE_OUTPUT = 'Error: FOREIGN KEY constraint failed\n';
const LINT_OUTPUT = 'lint: 2 findings\n';
const GIT_TIMEOUT_MS = 240_000;
const EXIT_CLEAN = 0;
const CLEAN: Captured = { status: EXIT_CLEAN, output: '' };
const temporary: string[] = [];

interface Checkout {
  readonly root: string;
  readonly environment: GitEnvironment;
}

interface TeedRecorder {
  readonly tools: Tools;
  readonly teed: string[];
  readonly plain: string[];
}

let stderr: string[] = [];

beforeEach(() => {
  stderr = [];
  rs.spyOn(console, 'log').mockImplementation(() => undefined);
  rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
    stderr.push(parts.join(' '));
  });
});

afterEach(() => {
  rs.restoreAllMocks();
});

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

function checkout(): Checkout {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'push-retry-')));
  temporary.push(folder);
  const environment = isolatedGitEnvironment(path.join(folder, 'home'));
  const root = path.join(folder, 'work');
  fixtureGit(folder, ['init', '--quiet', root], environment);
  commitAll(root, { 'README.txt': 'base\n' }, environment);
  fixtureGit(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD'], environment);
  return { root, environment };
}

function teedRecorder(
  results: Readonly<Record<string, readonly (Captured | ScriptIoError)[]>> = {},
): TeedRecorder {
  const teed: string[] = [];
  const plain: string[] = [];
  const served = new Map<string, number>();
  const teedRunner: TeedRun = async (command, args) => {
    const line = [command, ...args].join(' ');
    teed.push(line);
    const index = served.get(line) ?? 0;
    served.set(line, index + 1);
    const next = results[line]?.[index] ?? CLEAN;
    return await Promise.resolve(next instanceof ScriptIoError ? err(next) : ok(next));
  };
  const tools: Tools = {
    run: async (command, args) => {
      plain.push([command, ...args].join(' '));
      return await Promise.resolve(ok(EXIT_CLEAN));
    },
    runNx: withSqliteRetry(teedRunner),
  };
  return { tools, teed, plain };
}

function retryStepsOf(commands: readonly string[]): readonly string[] {
  return commands.filter((command) => RETRY_STEPS.includes(command));
}

async function push(tools: Tools): Promise<number> {
  const { root, environment } = checkout();
  return await main([], root, tools, environment, BRANCH_PUSH, SETTINGS);
}

describe('[push-checks] a Nx step that hits the SQLite foreign key error runs once more', () => {
  it(
    '[PXR-01] the affected step runs again after a failed run with the error text and the hook ends 0 when the second run passes',
    async () => {
      const { tools, teed, plain } = teedRecorder({
        [AFFECTED_COMMAND]: [{ status: 1, output: SQLITE_OUTPUT }, CLEAN],
      });
      expect(await push(tools)).toBe(EXIT_CLEAN);
      expect(retryStepsOf(teed)).toEqual([BUILD_COMMAND, AFFECTED_COMMAND, AFFECTED_COMMAND]);
      expect(plain).toEqual([]);
      expect(stderr.join('\n')).toContain('push-checks:');
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PXR-02] the build step runs again the same way and the affected step still runs once',
    async () => {
      const { tools, teed } = teedRecorder({
        [BUILD_COMMAND]: [{ status: 1, output: `${LINT_OUTPUT}${SQLITE_OUTPUT}` }, CLEAN],
      });
      expect(await push(tools)).toBe(EXIT_CLEAN);
      expect(retryStepsOf(teed)).toEqual([BUILD_COMMAND, BUILD_COMMAND, AFFECTED_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PXR-03] two runs with the error text make exactly two runs and the hook ends with the code of the second',
    async () => {
      const { tools, teed } = teedRecorder({
        [AFFECTED_COMMAND]: [
          { status: 1, output: SQLITE_OUTPUT },
          { status: 4, output: SQLITE_OUTPUT },
        ],
      });
      expect(await push(tools)).toBe(4);
      expect(teed).toEqual([BUILD_COMMAND, AFFECTED_COMMAND, AFFECTED_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PXR-04] a failed run with another message runs once and the hook ends with its code',
    async () => {
      const affected = teedRecorder({
        [AFFECTED_COMMAND]: [{ status: 3, output: LINT_OUTPUT }, CLEAN],
      });
      expect(await push(affected.tools)).toBe(3);
      expect(affected.teed).toEqual([BUILD_COMMAND, AFFECTED_COMMAND]);
      const build = teedRecorder({ [BUILD_COMMAND]: [{ status: 5, output: LINT_OUTPUT }, CLEAN] });
      expect(await push(build.tools)).toBe(5);
      expect(build.teed).toEqual([BUILD_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PXR-05] a run that ends 0 is not run again, also when its output holds the error text',
    async () => {
      const { tools, teed } = teedRecorder({
        [AFFECTED_COMMAND]: [
          { status: 0, output: SQLITE_OUTPUT },
          { status: 9, output: '' },
        ],
      });
      expect(await push(tools)).toBe(EXIT_CLEAN);
      expect(retryStepsOf(teed)).toEqual([BUILD_COMMAND, AFFECTED_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PXR-06] [regression] a tools set without runNx runs each step once through run',
    async () => {
      const commands: string[] = [];
      const tools: Tools = {
        run: async (command, args) => {
          commands.push([command, ...args].join(' '));
          return await Promise.resolve(ok(EXIT_CLEAN));
        },
      };
      expect(await push(tools)).toBe(EXIT_CLEAN);
      expect(retryStepsOf(commands)).toEqual([BUILD_COMMAND, AFFECTED_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PXR-07] a failure result of the teed runner, on the first run or on the retry, ends the hook with the setup code',
    async () => {
      const cannotStart = new ScriptIoError({ message: 'pnpm: spawn pnpm ENOENT' });
      const first = teedRecorder({ [AFFECTED_COMMAND]: [cannotStart] });
      expect(await push(first.tools)).toBe(EXIT_SETUP);
      expect(first.teed).toEqual([BUILD_COMMAND, AFFECTED_COMMAND]);
      expect(stderr.join('\n')).toContain('push-checks: pnpm cannot start');
      stderr = [];
      const second = teedRecorder({
        [AFFECTED_COMMAND]: [{ status: 1, output: SQLITE_OUTPUT }, cannotStart],
      });
      expect(await push(second.tools)).toBe(EXIT_SETUP);
      expect(second.teed).toEqual([BUILD_COMMAND, AFFECTED_COMMAND, AFFECTED_COMMAND]);
      expect(stderr.join('\n')).toContain('push-checks: pnpm cannot start');
    },
    GIT_TIMEOUT_MS,
  );
});
