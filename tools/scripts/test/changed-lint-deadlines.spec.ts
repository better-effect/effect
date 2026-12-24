import { chmodSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';
import { spawnChangedLint } from './support/changed-lint.ts';

const DEADLINE_MS = 500;
const STUCK_MS = 5_000;
const CASE_TIMEOUT_MS = 30_000;
const STUCK_GIT = `#!/bin/sh\nexec /bin/sleep ${String(STUCK_MS / 1_000)}\n`;
const STUCK_NODE = `--import=data:text/javascript,await(new%20Promise((done)=>setTimeout(done,${String(STUCK_MS)})))`;

type DeadlineGit = (
  cwd: string,
  args: readonly string[],
  environment: GitEnvironment,
  timeoutMs: number,
) => string;

const git: DeadlineGit = fixtureGit;
const temporary: string[] = [];

interface Scratch {
  readonly folder: string;
  readonly environment: GitEnvironment;
}

function scratch(): Scratch {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-deadline-')));
  temporary.push(folder);
  return { folder, environment: isolatedGitEnvironment(path.join(folder, 'home')) };
}

function expectFailure(act: () => unknown, message: RegExp): void {
  const started = performance.now();
  expect(act).toThrow(message);
  expect(performance.now() - started).toBeLessThan(STUCK_MS);
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[changed-lint] the deadlines of the fixture processes', () => {
  it(
    '[SPD-01] a stuck git ends at its deadline and the failure names the git command',
    () => {
      const { folder, environment } = scratch();
      const bin = path.join(folder, 'bin');
      writeTree(bin, { git: STUCK_GIT });
      chmodSync(path.join(bin, 'git'), 0o755);
      expectFailure(
        () => git(folder, ['status', '--short'], { ...environment, PATH: bin }, DEADLINE_MS),
        /git status --short\nspawnSync git ETIMEDOUT \(deadline 500 ms\)/,
      );
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SPD-02] [regression] a stuck changed-lint ends at its deadline and the failure names its command',
    () => {
      const { folder, environment } = scratch();
      const stuck = { root: folder, environment: { ...environment, NODE_OPTIONS: STUCK_NODE } };
      expectFailure(
        () => spawnChangedLint(stuck, ['--base', 'reviewed'], DEADLINE_MS),
        /changed-lint\.ts --base reviewed \(deadline 500 ms\)\nspawnSync .+ ETIMEDOUT/,
      );
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SPD-03] a git that cannot start is named with the spawn error',
    () => {
      const { folder, environment } = scratch();
      expectFailure(
        () => git(folder, ['status'], { ...environment, PATH: folder }, DEADLINE_MS),
        /git status\nspawnSync git ENOENT/,
      );
    },
    CASE_TIMEOUT_MS,
  );
});
