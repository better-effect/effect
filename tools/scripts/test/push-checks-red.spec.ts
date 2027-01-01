import { ok } from '@better-effect/core';
import { afterAll, afterEach, describe, expect, it, rs } from '@rstest/core';
import { main } from '@better-effect/tools-hooks/push-checks';
import type { Environment, PushedRef, Tools } from '@better-effect/tools-hooks/push-checks';
import {
  isRedSubject,
  redCommitOfPush,
  redScopeEnvironment,
  repositoryOf,
} from '@better-effect/tools-hooks/push-red-scope';
import {
  commit,
  git,
  makeRepo,
  mergeMain,
  tempDir,
  removeTempDirs,
} from '@better-effect/tools-test-support/pr-frozen';
import type { Repo } from '@better-effect/tools-test-support/pr-frozen';
import { stubEnvironment } from '@better-effect/tools-test-support/git-environment';
import { isolatedGitEnvironment } from '@better-effect/tools-test-support/isolated-git';

const ZERO = '0'.repeat(40);

const RED_SUBJECT = 'test(tools): x red';

const FEAT_SUBJECT = 'feat(tools): x';

const CHECK_SCRIPT = 'scripts/check-red-scope.ts';
const SETTINGS = {
  base: 'origin/main',
  buildProject: 'lint',
  pushTargets: 'lint,typecheck',
  redScopeScript: CHECK_SCRIPT,
};

const CHECK_LINE = (sha: string): string =>
  `node --conditions=@better-effect/source ${CHECK_SCRIPT} ${sha}`;

const BUILD_LINE = 'pnpm nx run-many -t build -p lint --output-style=static';

const AFFECTED_LINE = 'pnpm nx affected -t lint,typecheck --base=origin/main --output-style=static';

const CHANGED_LINT_LINE = 'pnpm nx run tools:changed-lint --output-style=static';

const ORIGIN_URL = 'git@github.com:owner/repo.git';

const TOKEN_VARIABLE = 'GITHUB_TOKEN';

const FALLBACK_TOKEN_VARIABLE = 'GH_TOKEN';

const SHELL_TOKEN = 'tok-shell';

function pushedRef(remoteRef: string, localSha: string): PushedRef {
  return { localRef: remoteRef, localSha, remoteRef, remoteSha: ZERO };
}

function redRepo(): Repo {
  const repo = makeRepo();
  git(repo.cwd, ['update-ref', 'refs/remotes/origin/main', repo.baseSha]);
  return repo;
}

function redCommitOn(repo: Repo): string {
  return commit(repo.cwd, RED_SUBJECT, { 'packages/core/src/op.ts': 'export const op = 1;\n' });
}

const GH_PREFIXES: readonly string[] = Object.freeze(['GH_', 'GITHUB_']);

function environmentFor(): Environment {
  const home = tempDir();
  const inherited = Object.entries(isolatedGitEnvironment(home));
  return Object.fromEntries(
    inherited.filter(([name]) => !GH_PREFIXES.some((prefix) => name.startsWith(prefix))),
  );
}

function recorder(): { readonly tools: Tools; readonly commands: string[] } {
  const commands: string[] = [];
  const tools: Tools = {
    run: async (command, args) => {
      commands.push([command, ...args].join(' '));
      return await Promise.resolve(ok(0));
    },
  };
  return { tools, commands };
}

function stdinOf(refs: readonly PushedRef[]): string {
  return refs
    .map((ref) => `${ref.localRef} ${ref.localSha} ${ref.remoteRef} ${ref.remoteSha}`)
    .join('\n');
}

afterAll(removeTempDirs);

afterEach(() => {
  rs.unstubAllEnvs();
});

describe('[push-checks-red] a RED push runs check-red-scope before the build', () => {
  it('[PC-RED-01] a push of issue-12 whose tip is a RED commit runs the check, then build, affected and changed-lint (valid)', async () => {
    const repo = redRepo();
    const tip = redCommitOn(repo);
    const { tools, commands } = recorder();
    const status = await main(
      [],
      repo.cwd,
      tools,
      environmentFor(),
      stdinOf([pushedRef('refs/heads/issue-12', tip)]),
      SETTINGS,
    );
    expect(status).toBe(0);
    expect(commands).toEqual([CHECK_LINE(tip), BUILD_LINE, AFFECTED_LINE, CHANGED_LINT_LINE]);
  });

  it('[PC-RED-02] a RED push whose check exits 1 stops before the build (invalid)', async () => {
    const repo = redRepo();
    const tip = redCommitOn(repo);
    const commands: string[] = [];
    const tools: Tools = {
      run: async (command, args) => {
        const line = [command, ...args].join(' ');
        commands.push(line);
        return await Promise.resolve(ok(line === CHECK_LINE(tip) ? 1 : 0));
      },
    };
    const status = await main(
      [],
      repo.cwd,
      tools,
      environmentFor(),
      stdinOf([pushedRef('refs/heads/issue-12', tip)]),
      SETTINGS,
    );
    expect(status).toBe(1);
    expect(commands).toEqual([CHECK_LINE(tip)]);
  });

  it('[PC-RED-03] a non-RED push runs no check: another branch, a feat tip, a tag and a deletion (valid)', async () => {
    const repo = redRepo();
    const red = redCommitOn(repo);
    const feat = commit(repo.cwd, FEAT_SUBJECT, {
      'packages/core/src/op.ts': 'export const op = 2;\n',
    });
    const { tools, commands } = recorder();
    const status = await main(
      [],
      repo.cwd,
      tools,
      environmentFor(),
      stdinOf([
        pushedRef('refs/heads/feature', red),
        pushedRef('refs/heads/issue-12', feat),
        pushedRef('refs/tags/v1', red),
        { localRef: '(delete)', localSha: ZERO, remoteRef: 'refs/heads/old', remoteSha: red },
      ]),
      SETTINGS,
    );
    expect(status).toBe(0);
    expect(commands.filter((line) => line.includes('check-red-scope'))).toEqual([]);
    expect(commands).toEqual([BUILD_LINE, AFFECTED_LINE, CHANGED_LINT_LINE]);
  });

  it('[PC-RED-04] a RED commit followed by a merge of main as the tip still finds the RED commit (edge)', async () => {
    const repo = redRepo();
    const red = redCommitOn(repo);
    mergeMain(repo, { 'other/main.ts': 'main\n' });
    const headSha = git(repo.cwd, ['rev-parse', 'HEAD']);
    const { tools, commands } = recorder();
    await main(
      [],
      repo.cwd,
      tools,
      environmentFor(),
      stdinOf([pushedRef('refs/heads/issue-12', headSha)]),
      SETTINGS,
    );
    expect(commands[0]).toBe(CHECK_LINE(red));
  });

  it('[PC-RED-05] the environment of the check: PR body, head ref, repository from the origin URL, and the token (valid)', async () => {
    const repo = redRepo();
    git(repo.cwd, ['remote', 'add', 'origin', ORIGIN_URL]);
    const env = await redScopeEnvironment(
      repo.cwd,
      { ...environmentFor(), [TOKEN_VARIABLE]: 'tok-a' },
      12,
      undefined,
    );
    expect(env).toMatchObject({
      PR_BODY: 'Closes #12',
      GITHUB_HEAD_REF: 'issue-12',
      GITHUB_REPOSITORY: 'owner/repo',
      [TOKEN_VARIABLE]: 'tok-a',
    });
    expect(repositoryOf(ORIGIN_URL)).toBe('owner/repo');
    expect(repositoryOf('https://github.com/owner/repo')).toBe('owner/repo');
    expect(repositoryOf('https://example.com/owner/repo')).toBeUndefined();
  });

  it('[PC-RED-06] without a token variable, the token comes from GH_TOKEN, then from the gh CLI, and is absent when neither gives one (edge)', async () => {
    const repo = redRepo();
    git(repo.cwd, ['remote', 'add', 'origin', ORIGIN_URL]);
    const fromFallback = await redScopeEnvironment(
      repo.cwd,
      { ...environmentFor(), [FALLBACK_TOKEN_VARIABLE]: 'tok-b' },
      12,
      undefined,
    );
    expect(fromFallback[TOKEN_VARIABLE]).toBe('tok-b');
    const fromCli = await redScopeEnvironment(
      repo.cwd,
      environmentFor(),
      12,
      async () => await Promise.resolve('tok'),
    );
    expect(fromCli[TOKEN_VARIABLE]).toBe('tok');
    const absent = await redScopeEnvironment(repo.cwd, environmentFor(), 12, undefined);
    expect(absent[TOKEN_VARIABLE]).toBeUndefined();
  });

  it('[PC-RED-07] [regression] only a subject of the RED form is a RED subject (valid, invalid)', () => {
    expect(isRedSubject(RED_SUBJECT)).toBe(true);
    expect(isRedSubject('test(tools)!: x red')).toBe(true);
    expect(isRedSubject('test(tools): split spec')).toBe(false);
    expect(isRedSubject('feat(tools): x red')).toBe(false);
  });

  it('[PC-RED-08] the RED commit of a pushed ref is undefined for a non-RED tip and the tip for a RED one (valid, invalid)', async () => {
    const repo = redRepo();
    const red = redCommitOn(repo);
    const feat = commit(repo.cwd, FEAT_SUBJECT, {
      'packages/core/src/op.ts': 'export const op = 2;\n',
    });
    expect(
      await redCommitOfPush(repo.cwd, environmentFor(), pushedRef('refs/heads/issue-12', red)),
    ).toBe(red);
    expect(
      await redCommitOfPush(repo.cwd, environmentFor(), pushedRef('refs/heads/issue-12', feat)),
    ).toBeUndefined();
  });

  it('[PC-RED-3083-1] a subject with no scope or an empty scope is not a RED subject (invalid)', () => {
    expect(isRedSubject('test: x red')).toBe(false);
    expect(isRedSubject('test!: x red')).toBe(false);
    expect(isRedSubject('test(): x red')).toBe(false);
  });

  it('[PC-RED-3114-1] a GH_TOKEN of the shell gives no token to a case that sets none (edge)', async () => {
    const repo = redRepo();
    stubEnvironment({ [FALLBACK_TOKEN_VARIABLE]: SHELL_TOKEN, [TOKEN_VARIABLE]: undefined });
    const env = await redScopeEnvironment(repo.cwd, environmentFor(), 12, undefined);
    expect(env[TOKEN_VARIABLE]).toBeUndefined();
  });

  it('[PC-RED-3114-2] a GITHUB_TOKEN of the shell does not replace the GH_TOKEN that a case sets (edge)', async () => {
    const repo = redRepo();
    stubEnvironment({ [FALLBACK_TOKEN_VARIABLE]: undefined, [TOKEN_VARIABLE]: SHELL_TOKEN });
    const env = await redScopeEnvironment(
      repo.cwd,
      { ...environmentFor(), [FALLBACK_TOKEN_VARIABLE]: 'tok-b' },
      12,
      undefined,
    );
    expect(env[TOKEN_VARIABLE]).toBe('tok-b');
  });

  it('[PC-RED-3114-3] the environment of a case holds no other gh variable of the shell and keeps a name that only looks like one (edge)', () => {
    stubEnvironment({ GH_HOST: 'gh.invalid', GHOST_NAME: 'kept' });
    const env = environmentFor();
    expect(env['GH_HOST']).toBeUndefined();
    expect(env['GHOST_NAME']).toBe('kept');
  });
});
