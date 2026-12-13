import { mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok } from '@better-effect/core';
import { afterAll, afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { isNothingToCheck, main, parsePushedRefs, resolveBase } from '../push-checks.ts';
import type { PushedRef, Tools } from '../push-checks.ts';
import { commitAll, fixtureGit, isolatedGitEnvironment } from './support/isolated-git.ts';
import type { GitEnvironment } from './support/isolated-git.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PRE_PUSH_FILE = '.husky/pre-push';
const PRE_PUSH_LINE =
  'node --conditions=@better-effect/source tools/scripts/run-push-checks.ts "$@"';
const BUILD_COMMAND = 'pnpm nx run-many -t build -p lint --output-style=static';
const AFFECTED_COMMAND =
  'pnpm nx affected -t lint,typecheck --base=origin/main --output-style=static';
const CHANGED_LINT_COMMAND = 'pnpm nx run tools:changed-lint --output-style=static';
const FETCH_HINT = 'run: git fetch origin main';
const EXIT_CLEAN = 0;
const EXIT_SETUP = 2;
const GIT_TIMEOUT_MS = 240_000;
const ZERO = '0'.repeat(40);
const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const BRANCH_PUSH = `refs/heads/feature ${SHA} refs/heads/feature ${OTHER_SHA}\n`;
const NEW_BRANCH_PUSH = `refs/heads/feature ${SHA} refs/heads/feature ${ZERO}\n`;
const DELETE_PUSH = `(delete) ${ZERO} refs/heads/old ${SHA}\n`;
const TAG_PUSH = `refs/tags/v1 ${SHA} refs/tags/v1 ${ZERO}\n`;
const temporary: string[] = [];

interface Remote {
  readonly folder: string;
  readonly origin: string;
  readonly environment: GitEnvironment;
}

interface Recorder {
  readonly tools: Tools;
  readonly commands: string[];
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

function remote(): Remote {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'push-checks-')));
  temporary.push(folder);
  const environment = isolatedGitEnvironment(path.join(folder, 'home'));
  const origin = path.join(folder, 'origin.git');
  const seed = path.join(folder, 'seed');
  fixtureGit(folder, ['init', '--quiet', '--bare', origin], environment);
  fixtureGit(folder, ['init', '--quiet', seed], environment);
  commitAll(seed, { 'README.txt': 'base\n' }, environment);
  fixtureGit(seed, ['remote', 'add', 'origin', origin], environment);
  fixtureGit(seed, ['push', '--quiet', 'origin', 'main'], environment);
  return { folder, origin, environment };
}

function clone({ folder, origin, environment }: Remote): string {
  const work = path.join(folder, 'work');
  fixtureGit(folder, ['clone', '--quiet', origin, work], environment);
  return work;
}

function withoutBase({ folder, origin, environment }: Remote): string {
  const work = path.join(folder, 'work');
  fixtureGit(folder, ['init', '--quiet', work], environment);
  fixtureGit(work, ['remote', 'add', 'origin', origin], environment);
  return work;
}

function recorder(statuses: Readonly<Record<string, number>> = {}): Recorder {
  const commands: string[] = [];
  const tools: Tools = {
    run: async (command, args) => {
      const line = [command, ...args].join(' ');
      commands.push(line);
      return await Promise.resolve(ok(statuses[line] ?? 0));
    },
  };
  return { tools, commands };
}

function reference(localRef: string, localSha: string, remoteRef: string, remoteSha: string) {
  return { localRef, localSha, remoteRef, remoteSha } satisfies PushedRef;
}

describe('[push-checks] the pre-push hook resolves the base and runs the affected targets', () => {
  it(
    '[PK-01] origin/main present: the base resolves without a fetch',
    async () => {
      const source = remote();
      const work = clone(source);
      renameSync(source.origin, path.join(source.folder, 'moved.git'));
      expect(await resolveBase(work, source.environment)).toEqual({
        ok: true,
        base: 'origin/main',
      });
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-02] origin/main missing and fetchable: it is fetched and resolves',
    async () => {
      const source = remote();
      const work = withoutBase(source);
      expect(await resolveBase(work, source.environment)).toEqual({
        ok: true,
        base: 'origin/main',
      });
      const fetched = fixtureGit(
        work,
        ['rev-parse', 'refs/remotes/origin/main'],
        source.environment,
      );
      const published = fixtureGit(
        source.origin,
        ['rev-parse', 'refs/heads/main'],
        source.environment,
      );
      expect(fetched).toBe(published);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-03] origin/main missing and the fetch fails: status 2 and the message ends with run: git fetch origin main',
    async () => {
      const source = remote();
      const work = withoutBase(source);
      renameSync(source.origin, path.join(source.folder, 'moved.git'));
      const resolved = await resolveBase(work, source.environment);
      expect(resolved.ok).toBe(false);
      expect(resolved.ok ? '' : resolved.reason.trimEnd()).toMatch(/run: git fetch origin main$/);
      const { tools, commands } = recorder();
      const status = await main([], work, tools, source.environment, BRANCH_PUSH);
      expect(status).toBe(EXIT_SETUP);
      expect(stderr.join('\n').trimEnd().endsWith(FETCH_HINT)).toBe(true);
      expect(commands).toEqual([]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-04] a push list that only deletes branches ends 0 and starts nothing',
    async () => {
      const source = remote();
      const { tools, commands } = recorder();
      const status = await main([], clone(source), tools, source.environment, DELETE_PUSH);
      expect(status).toBe(EXIT_CLEAN);
      expect(commands).toEqual([]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-05] a push list of tags only ends 0 and starts nothing',
    async () => {
      const source = remote();
      const { tools, commands } = recorder();
      const status = await main([], clone(source), tools, source.environment, TAG_PUSH);
      expect(status).toBe(EXIT_CLEAN);
      expect(commands).toEqual([]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-06] a branch push runs the lint plugin build, the affected command and changed-lint, in that order',
    async () => {
      const source = remote();
      const { tools, commands } = recorder();
      const status = await main([], clone(source), tools, source.environment, BRANCH_PUSH);
      expect(status).toBe(EXIT_CLEAN);
      expect(commands).toEqual([BUILD_COMMAND, AFFECTED_COMMAND, CHANGED_LINT_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-07] a failing affected target returns its status',
    async () => {
      const source = remote();
      const { tools, commands } = recorder({ [AFFECTED_COMMAND]: 3 });
      const status = await main([], clone(source), tools, source.environment, BRANCH_PUSH);
      expect(status).toBe(3);
      expect(commands).toEqual([BUILD_COMMAND, AFFECTED_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-08] a failing lint plugin build stops before affected and returns its status',
    async () => {
      const source = remote();
      const { tools, commands } = recorder({ [BUILD_COMMAND]: 5 });
      const status = await main([], clone(source), tools, source.environment, BRANCH_PUSH);
      expect(status).toBe(5);
      expect(commands).toEqual([BUILD_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-15] a failing changed-lint step returns its status after the build and the affected command',
    async () => {
      const source = remote();
      const { tools, commands } = recorder({ [CHANGED_LINT_COMMAND]: 1 });
      const status = await main([], clone(source), tools, source.environment, BRANCH_PUSH);
      expect(status).toBe(1);
      expect(commands).toEqual([BUILD_COMMAND, AFFECTED_COMMAND, CHANGED_LINT_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-09] in a linked worktree the base resolves',
    async () => {
      const source = remote();
      const work = clone(source);
      const linked = path.join(source.folder, 'linked');
      fixtureGit(work, ['worktree', 'add', '--quiet', linked, '-b', 'linked'], source.environment);
      expect(await resolveBase(linked, source.environment)).toEqual({
        ok: true,
        base: 'origin/main',
      });
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-10] the three commands are exactly the strings of the acceptance criteria',
    async () => {
      const source = remote();
      const { tools, commands } = recorder();
      await main([], clone(source), tools, source.environment, NEW_BRANCH_PUSH);
      expect(commands).toEqual([
        'pnpm nx run-many -t build -p lint --output-style=static',
        'pnpm nx affected -t lint,typecheck --base=origin/main --output-style=static',
        'pnpm nx run tools:changed-lint --output-style=static',
      ]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[PK-11] an empty push list (hook started by hand) counts as a branch push',
    async () => {
      const source = remote();
      const { tools, commands } = recorder();
      const status = await main([], clone(source), tools, source.environment, '');
      expect(status).toBe(EXIT_CLEAN);
      expect(commands).toEqual([BUILD_COMMAND, AFFECTED_COMMAND, CHANGED_LINT_COMMAND]);
    },
    GIT_TIMEOUT_MS,
  );
});

describe('[push-checks] reading the refs git feeds to the hook', () => {
  it('[PK-12] a deletion line has an all-zero local sha, a malformed line is ignored, a line for refs/heads/ is a branch push', () => {
    const text = `${BRANCH_PUSH}${DELETE_PUSH}not four fields\n\n${TAG_PUSH}`;
    expect(parsePushedRefs(text)).toEqual([
      reference('refs/heads/feature', SHA, 'refs/heads/feature', OTHER_SHA),
      reference('(delete)', ZERO, 'refs/heads/old', SHA),
      reference('refs/tags/v1', SHA, 'refs/tags/v1', ZERO),
    ]);
    expect(parsePushedRefs('')).toEqual([]);
    expect(isNothingToCheck(parsePushedRefs(BRANCH_PUSH))).toBe(false);
    expect(isNothingToCheck(parsePushedRefs(DELETE_PUSH))).toBe(true);
    expect(isNothingToCheck(parsePushedRefs(TAG_PUSH))).toBe(true);
    expect(isNothingToCheck(parsePushedRefs(`${DELETE_PUSH}${TAG_PUSH}`))).toBe(true);
    expect(isNothingToCheck(parsePushedRefs(`${DELETE_PUSH}${BRANCH_PUSH}`))).toBe(false);
    expect(isNothingToCheck([])).toBe(false);
  });
});

describe('[push-checks] the husky pre-push file', () => {
  it('[PK-13] .husky/pre-push is exactly the one line that runs tools/scripts/run-push-checks.ts with --conditions=@better-effect/source and "$@"', () => {
    expect(readFileSync(path.join(REPO_ROOT, PRE_PUSH_FILE), 'utf8')).toBe(`${PRE_PUSH_LINE}\n`);
  });

  it('[PK-14] the pre-push file holds no no-verify, stash or HUSKY=0', () => {
    const hook = readFileSync(path.join(REPO_ROOT, PRE_PUSH_FILE), 'utf8');
    expect(hook).not.toMatch(/--no-verify|stash|HUSKY=0/);
  });
});
