import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { SessionCheckAsk } from '@better-effect/zf-model';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import { answeringExec, scriptedExec } from '@better-effect/zf-testkit';
import type { ScriptedExec } from '@better-effect/zf-testkit';
import { runSessionCheck, steeringFilesOf } from '../src/session-check.ts';
import type { SessionCheckContext, SessionCheckRun } from '../src/session-check.ts';
import {
  OXLINT_CONFIG,
  OXLINT_LIMIT_MS,
  REBASED_OXLINT_CONFIG,
  SESSION_CHECK_LIMIT_MS,
} from '../src/session-check-tools.ts';

const MAIN = '/main';
const TREE = '/main/.worktrees/x';
const GIT_DIR = '/main/.git/worktrees/x';
const LINT: SessionCheckAsk = { target: 'lint', project: 'cache' };
const LIST = 'pnpm nx show projects';
const GRAPH_PATH = `${MAIN}/.nx/workspace-data/project-graph.json`;
const TSC = 'node_modules/typescript-7/bin/tsc';
const GRAPH = JSON.stringify({
  nodes: {
    cache: {
      data: {
        root: 'packages/cache',
        targets: {
          lint: { options: { commands: ['oxlint packages/cache', 'eslint packages/cache'] } },
          typecheck: { options: { command: `node ${TSC} --build packages/cache` } },
        },
      },
    },
    tools: {
      data: {
        targets: {
          'changed-lint': {
            options: {
              command: 'node --conditions=source tools/check/changed.ts --base origin/main',
            },
          },
        },
      },
    },
    website: { data: { targets: { typecheck: { options: { command: 'astro check' } } } } },
  },
});
const OXLINTRC = JSON.stringify({
  jsPlugins: ['./tools/lint-local/local.plugin.ts'],
  overrides: [{ files: ['packages/*/src/**'] }],
});
const OXLINT_RUN = `node ${MAIN}/node_modules/oxlint/bin/oxlint --disable-nested-config --config ${MAIN}/${REBASED_OXLINT_CONFIG} packages/cache`;

function mainFiles(over: Readonly<Record<string, string>> = {}): MemoryFolder {
  return memoryFolder({ [GRAPH_PATH]: GRAPH, [`${MAIN}/${OXLINT_CONFIG}`]: OXLINTRC, ...over });
}

async function checked(
  exec: ScriptedExec,
  ask: SessionCheckAsk,
  over: Partial<SessionCheckContext> = {},
): Promise<SessionCheckRun> {
  const context: SessionCheckContext = {
    exec,
    files: mainFiles(),
    mainClone: MAIN,
    nxCacheFolder: '.nx/cache',
    signal: { aborted: false },
    droppedText: 'dropped',
    changes: () => async () => Promise.resolve(ok('')),
    gitDir: () => async () => Promise.resolve(ok(GIT_DIR)),
    ...over,
  };
  const result = await run(runSessionCheck(context, TREE, ask));
  return result.kind === 'ok'
    ? result.value
    : { verdict: 'not-run', text: result.kind, log: undefined };
}

function changed(status: string): Partial<SessionCheckContext> {
  return { changes: () => async () => Promise.resolve(ok(status)) };
}

describe('session check run: unit tests generated from this BDD description: Given a request that was read and the worktree of the run, When the director runs it, Then each command is a fixed list of words with a time limit, no token, no .env file and no Nx cache, it runs in that worktree, and each program, script and config of it comes from the main clone (SCR-01, SCR-02), a finding gives fail with the log of each step (SCR-03), a project that the main clone does not know and a target with another program are refused (SCR-04), a change of a file that decides what a check runs or writes is refused and starts nothing (SCR-05, SCR-06), an unread worktree state, project list, git folder or lint config, a dropped job, a time limit and a failed start each give their verdict with no log (SCR-07, SCR-08), and an edit of the check script, of a lint plugin or of node_modules in the worktree reaches no command (SCR-09)', () => {
  it('[SCR-01] typecheck and lint run the programs of the main clone in the worktree, with no word of the session but the project (valid)', async () => {
    const exec = scriptedExec();
    const files = mainFiles();
    expect((await checked(exec, { target: 'typecheck', project: 'cache' })).verdict).toBe('pass');
    const ran = await checked(exec, LINT, { files });
    expect(ran.verdict).toBe('pass');
    expect(ran.log).toContain('exit code: 0');
    expect(exec.calls.map((call) => [call.command, call.args, call.timeout])).toStrictEqual([
      ['node', [`${MAIN}/${TSC}`, '--build', 'packages/cache'], SESSION_CHECK_LIMIT_MS],
      ['node', OXLINT_RUN.split(' ').slice(1), OXLINT_LIMIT_MS],
      [
        'node',
        [
          `${MAIN}/node_modules/eslint/bin/eslint.js`,
          '--config',
          `${MAIN}/eslint.config.ts`,
          'packages/cache',
        ],
        SESSION_CHECK_LIMIT_MS - OXLINT_LIMIT_MS,
      ],
    ]);
    expect(files.texts.get(`${MAIN}/${REBASED_OXLINT_CONFIG}`)).toContain(
      `${MAIN}/tools/lint-local/local.plugin.ts`,
    );
    for (const call of exec.calls) {
      expect(call).toMatchObject({ cwd: TREE, heavy: true });
      expect(call.env).toMatchObject({
        NX_LOAD_DOT_ENV_FILES: 'false',
        NX_DAEMON: 'false',
        NX_SKIP_NX_CACHE: 'true',
      });
      expect(call.env?.['GH_TOKEN']).toBeUndefined();
      expect(call.env?.['GITHUB_TOKEN']).toBeUndefined();
    }
  });

  it('[SCR-02] changed-lint runs the script of the main clone with the git folder that the director knows, and the words of its target (valid)', async () => {
    const exec = scriptedExec();
    expect((await checked(exec, { target: 'changed-lint' })).verdict).toBe('pass');
    expect(exec.calls.map((call) => call.args)).toStrictEqual([
      [
        '--conditions=source',
        `${MAIN}/tools/check/changed.ts`,
        '--guest-git-dir',
        GIT_DIR,
        '--base',
        'origin/main',
      ],
    ]);
  });

  it('[SCR-03] a non-zero exit code gives fail with the code and the log of both lint programs (valid)', async () => {
    const ran = await checked(scriptedExec({ [OXLINT_RUN]: [2] }), LINT);
    expect(ran).toMatchObject({ verdict: 'fail', text: 'exit code 2: read the log' });
    expect(ran.log).toContain(`$ ${OXLINT_RUN}`);
    expect(ran.log).toContain('bin/eslint.js');
  });

  it('[SCR-04] a project that the main clone does not know after a new listing, and a target that runs another program, are refused with no check (invalid)', async () => {
    const exec = scriptedExec();
    expect(await checked(exec, { target: 'lint', project: 'nope' })).toStrictEqual({
      verdict: 'refused',
      text: 'Nx has no project nope',
      log: undefined,
    });
    expect(exec.calls.map((call) => [call.command, call.cwd])).toStrictEqual([['pnpm', MAIN]]);
    const other = scriptedExec();
    const website = await checked(other, { target: 'typecheck', project: 'website' });
    expect(website.verdict).toBe('refused');
    expect(other.calls).toStrictEqual([]);
  });

  it('[SCR-05] a changed file that decides what a check runs or writes is refused before any command starts (invalid)', async () => {
    const exec = scriptedExec();
    for (const file of ['packages/cache/project.json', 'packages/cache/tsconfig.lib.json']) {
      expect((await checked(exec, LINT, changed(` M ${file}\0`))).verdict).toBe('refused');
    }
    expect(exec.calls).toStrictEqual([]);
  });

  it('[SCR-06] the steering files are found at the root, in a folder, as new files and on both sides of a rename, and a source file is none (valid, invalid, exceptional)', () => {
    for (const status of [
      ' M package.json\0',
      '?? packages/new/project.json\0',
      ' M nx.json\0',
      ' M tsconfig.base.json\0',
      '?? .npmrc\0',
      '?? .pnpmfile.cjs\0',
      ' M pnpm-workspace.yaml\0',
      ' M eslint.config.ts\0',
      ' M .oxlintrc.json\0',
      '?? packages/cache/.env\0',
      '?? .lint.env.local\0',
      'R  packages/a/x.json\0packages/a/project.json\0',
      'R  package.json\0old.txt\0',
    ]) {
      expect(steeringFilesOf(status)).not.toStrictEqual([]);
    }
    expect(steeringFilesOf('')).toStrictEqual([]);
    expect(
      steeringFilesOf(' M packages/cache/src/a.ts\0?? packages/cache/test/env.spec.ts\0'),
    ).toStrictEqual([]);
  });

  it('[SCR-07] an unread worktree state, project list, git folder and lint config run no check (exceptional)', async () => {
    const exec = scriptedExec();
    const broken = (): Op<never, GitError> => async () =>
      Promise.resolve(err(new GitError({ message: 'no git', args: [], stderr: '' })));
    const ask = { target: 'changed-lint' };
    const unread = [
      await checked(exec, LINT, { changes: broken }),
      await checked(exec, ask, { gitDir: broken }),
      await checked(exec, ask, { gitDir: () => async () => Promise.resolve(ok(undefined)) }),
      await checked(exec, LINT, { files: mainFiles({ [`${MAIN}/${OXLINT_CONFIG}`]: 'no json' }) }),
    ];
    expect(unread.map((ran) => ran.verdict)).toStrictEqual(unread.map(() => 'not-run'));
    expect(exec.calls).toStrictEqual([]);
    const unlisted = await checked(scriptedExec({ [LIST]: [1] }), LINT, { files: memoryFolder() });
    expect(unlisted.verdict).toBe('not-run');
  });

  it('[SCR-08] a dropped job is busy, a time limit is time-limit and a failed start is not-run (exceptional)', async () => {
    const ask = { target: 'changed-lint' };
    expect((await checked(answeringExec({ error: 'timeout' }), ask)).verdict).toBe('time-limit');
    expect((await checked(answeringExec({ error: 'failed' }), ask)).verdict).toBe('not-run');
    const dropped = await checked(answeringExec({ error: 'failed' }), ask, {
      droppedText: 'fake failed',
    });
    expect(dropped).toMatchObject({ verdict: 'busy', log: undefined });
  });

  it('[SCR-09] an edit of the check script, of a lint plugin and of node_modules in the worktree reaches no command: no program, script or config is a path of the worktree or a relative path (invalid)', async () => {
    const asks: readonly SessionCheckAsk[] = [
      LINT,
      { target: 'typecheck', project: 'cache' },
      { target: 'changed-lint' },
    ];
    for (const status of [
      ` M ${['tools', 'scripts', 'changed-lint.ts'].join('/')}\0`,
      ' M tools/lint-local/local.plugin.ts\0',
      '',
    ]) {
      for (const ask of asks) {
        const exec = scriptedExec();
        expect((await checked(exec, ask, changed(status))).verdict).toBe('pass');
        for (const call of exec.calls) {
          expect(call.command).toBe('node');
          const code = call.args.filter((word) => /\.[cm]?[jt]s$|\.json$|\/bin\//u.test(word));
          expect(code).not.toStrictEqual([]);
          expect(
            code.filter((word) => !word.startsWith(`${MAIN}/`) || word.startsWith(TREE)),
          ).toStrictEqual([]);
        }
      }
    }
  });
});
