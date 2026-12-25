import { chmodSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  callerRepository,
  commitAll,
  fixtureGit,
  repositoryState,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';
import {
  BASE_REF,
  CLEAN,
  CONFIG,
  DID_NOT_LOAD,
  FINDING,
  MEMO,
  NO_CONFIG,
  NO_KERNEL,
  NO_MERGE_BASE,
  PASS_LINE,
  PROCESS_TIMEOUT_MS,
  createFixtures,
  expectFindings,
  expectRefusal,
  pathsOf,
  spawnChangedLint,
} from './support/changed-lint.ts';
import type { Run } from './support/changed-lint.ts';

const DEADLINE_MS = 500;
const STUCK_MS = 5_000;
const STUCK_GIT = `#!/bin/sh\nexec /bin/sleep ${String(STUCK_MS / 1_000)}\n`;
const STUCK_NODE = `--import=data:text/javascript,await(new%20Promise((done)=>setTimeout(done,${String(STUCK_MS)})))`;

type DeadlineGit = (
  cwd: string,
  args: readonly string[],
  environment: GitEnvironment,
  timeoutMs: number,
) => string;

const git: DeadlineGit = fixtureGit;

const { changed, cleanup, repository, run } = createFixtures();

afterAll(cleanup);

function expectFailure(act: () => unknown, message: RegExp): void {
  const started = performance.now();
  expect(act).toThrow(message);
  expect(performance.now() - started).toBeLessThan(STUCK_MS);
}

describe('[changed-lint] the full rule set on the changed files', () => {
  it(
    '[CL-6] [regression] a missing base ref is a setup problem and never a pass, with or without the kernel',
    () => {
      const kernelless = repository({}, CONFIG, NO_KERNEL);
      commitAll(kernelless.root, { [MEMO]: CLEAN }, kernelless.environment);
      for (const fixture of [changed({ [MEMO]: CLEAN }), kernelless]) {
        fixtureGit(fixture.root, ['update-ref', '-d', BASE_REF], fixture.environment);
        expectRefusal(run(fixture), NO_MERGE_BASE);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-9] a missing root config and a default export that is no array are setup problems',
    () => {
      const missing = repository({}, NO_CONFIG);
      commitAll(missing.root, { [MEMO]: CLEAN }, missing.environment);
      const wrong = changed({ [MEMO]: CLEAN }, 'export default { rules: {} };\n');
      for (const fixture of [missing, wrong]) {
        expectRefusal(run(fixture), /^changed-lint: .+; nothing was linted$/m);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-10] an unknown argument and a base option without a value print the usage and lint nothing',
    () => {
      const fixture = changed({ [MEMO]: FINDING });
      for (const args of [['--all'], ['--base'], ['--base', 'origin/main', 'extra']]) {
        const result = run(fixture, ...args);
        expect(`${result.stdout}${result.stderr}`).toMatch(/usage.*--base/i);
        expect(result.stdout).not.toMatch(/findings|0 files/);
        expect(result.status, result.stderr).toBe(2);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-12] inherited git variables of another repository do not redirect the run or change it',
    () => {
      const fixture = changed({ [MEMO]: FINDING });
      const caller = path.join(fixture.folder, 'caller');
      const inherited = callerRepository(caller, fixture.environment);
      const before = repositoryState(caller, fixture.environment);
      const result = run({ ...fixture, environment: inherited });
      expect(pathsOf(expectFindings(result, 1))).toStrictEqual([MEMO]);
      expect(repositoryState(caller, fixture.environment)).toStrictEqual(before);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-13] a root config that does not finish loading is named and never ends as a pass',
    () => {
      const load = (statement: string): Run => run(changed({ [MEMO]: CLEAN }, `${statement};\n`));
      const thrown = ["throw new Error('config boom')", "throw 'config boom'"].map(load);
      const bare = load('throw undefined');
      const silent = load('process.exit(0)');
      const loud = load('process.exit(3)');
      for (const result of [...thrown, bare, silent, loud]) {
        expect(result.stderr).toMatch(DID_NOT_LOAD);
        expect(result.stdout).not.toMatch(PASS_LINE);
      }
      for (const result of [...thrown, bare]) {
        expect(result.status).toStrictEqual(expect.any(Number));
        expect(result.status).not.toBe(0);
      }
      for (const result of thrown) expect(result.stderr).toContain('config boom');
      expect([silent.status, loud.status]).toStrictEqual([2, 3]);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-28] a guest run lints another worktree with the config of this repository and the named git folder, and loads no config, plugin or git config of that worktree',
    () => {
      const fixture = changed({ [MEMO]: FINDING }, "throw new Error('config boom');\n");
      const gitDir = path.join(fixture.folder, 'pinned');
      const marker = path.join(fixture.folder, 'monitor-ran');
      renameSync(path.join(fixture.root, '.git'), gitDir);
      fixtureGit(fixture.root, ['init', '--quiet'], fixture.environment);
      fixtureGit(
        fixture.root,
        ['config', 'core.fsmonitor', `touch '${marker}'; false`],
        fixture.environment,
      );
      const result = run(fixture, '--guest-git-dir', gitDir);
      expect(pathsOf(expectFindings(result, 1))).toStrictEqual([MEMO]);
      expect(result.stderr).not.toContain('config boom');
      expect(existsSync(marker)).toBe(false);
      const bare = run(fixture, '--guest-git-dir');
      expect(bare.stderr).toMatch(/usage.*--guest-git-dir/i);
      expect(bare.status).toBe(2);
    },
    PROCESS_TIMEOUT_MS,
  );
});

describe('[changed-lint] the deadlines of the fixture processes', () => {
  it(
    '[SPD-01] a stuck git ends at its deadline and the failure names the git command',
    () => {
      const { folder, environment } = repository();
      const bin = path.join(folder, 'bin');
      writeTree(bin, { git: STUCK_GIT });
      chmodSync(path.join(bin, 'git'), 0o755);
      expectFailure(
        () => git(folder, ['status', '--short'], { ...environment, PATH: bin }, DEADLINE_MS),
        /git status --short\nspawnSync git ETIMEDOUT \(deadline 500 ms\)/,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[SPD-02] [regression] a stuck changed-lint ends at its deadline and the failure names its command',
    () => {
      const { root, environment } = repository();
      const stuck = { root, environment: { ...environment, NODE_OPTIONS: STUCK_NODE } };
      expectFailure(
        () => spawnChangedLint(stuck, ['--base', 'reviewed'], DEADLINE_MS),
        /changed-lint\.ts --base reviewed \(deadline 500 ms\)\nspawnSync .+ ETIMEDOUT/,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[SPD-03] a git that cannot start is named with the spawn error',
    () => {
      const { folder, environment } = repository();
      expectFailure(
        () => git(folder, ['status'], { ...environment, PATH: folder }, DEADLINE_MS),
        /git status\nspawnSync git ENOENT/,
      );
    },
    PROCESS_TIMEOUT_MS,
  );
});
