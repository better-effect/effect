import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HARDENED_WORDS } from '@better-effect/zf-git';
import type { ExecInput } from '@better-effect/zf-ports';
import { scriptedExec } from '@better-effect/zf-testkit';
import type { ScriptedExec, ScriptedHooks } from '@better-effect/zf-testkit';

const IDENTITY = Object.freeze({
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const COMMON_ARGS = Object.freeze(['rev-parse', '--path-format=absolute', '--git-common-dir']);
const ADMIN_ARGS = Object.freeze(['rev-parse', '--path-format=absolute', '--absolute-git-dir']);

export interface ScriptedLab {
  readonly root: string;
  readonly main: string;
  readonly wt: string;
  readonly pinOf: (folder: string) => readonly string[];
  readonly keyOf: (folder: string, ...args: string[]) => string;
  readonly scripted: (
    codes?: Readonly<Record<string, readonly number[]>>,
    hooks?: ScriptedHooks,
  ) => ScriptedExec;
  readonly verbsOf: (exec: ScriptedExec) => readonly ExecInput[];
  readonly drop: () => void;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...IDENTITY },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function scriptedLab(): ScriptedLab {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-scripted-')));
  const main = path.join(root, 'main');
  git(root, 'init', '-q', '-b', 'main', main);
  writeFileSync(path.join(main, 'file.txt'), 'one\n');
  git(main, 'add', 'file.txt');
  git(main, 'commit', '-q', '-m', 'first');
  const wt = path.join(root, 'wt');
  git(main, 'worktree', 'add', '-q', '--detach', wt, 'HEAD');
  const common = path.join(main, '.git');
  const admin = git(wt, 'rev-parse', '--absolute-git-dir');
  const pinOf = (folder: string): readonly string[] =>
    folder === main
      ? [`--git-dir=${common}`, `--work-tree=${main}`]
      : [`--git-dir=${admin}`, `--work-tree=${folder}`];
  const keyOf = (folder: string, ...args: string[]): string =>
    ['git', ...pinOf(folder), ...HARDENED_WORDS, ...args].join(' ');
  const commonWords = [...HARDENED_WORDS, ...COMMON_ARGS].join(' ');
  const commonKey = `git ${commonWords}`;
  const adminWords = [...HARDENED_WORDS, ...ADMIN_ARGS].join(' ');
  const adminKey = `git ${adminWords}`;
  return {
    root,
    main,
    wt,
    pinOf,
    keyOf,
    scripted: (codes = {}, hooks = {}) =>
      scriptedExec(codes, {
        ...hooks,
        stdout: { [commonKey]: `${common}\n`, [adminKey]: `${admin}\n`, ...hooks.stdout },
      }),
    verbsOf: (exec) =>
      exec.calls.filter((call) => {
        const words = call.args.join(' ');
        return (
          !(call.cwd === main && words === commonWords) &&
          words !== adminWords &&
          !call.args.includes('--show-scope')
        );
      }),
    drop: () => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function mainPin(main: string): readonly string[] {
  return [`--git-dir=${path.join(main, '.git')}`, `--work-tree=${main}`];
}

export function scriptedOn(main: string): ScriptedExec {
  const words = [...HARDENED_WORDS, ...COMMON_ARGS].join(' ');
  return scriptedExec({}, { stdout: { [`git ${words}`]: `${path.join(main, '.git')}\n` } });
}

export function verbsOf(exec: ScriptedExec, main: string): readonly ExecInput[] {
  const words = [...HARDENED_WORDS, ...COMMON_ARGS].join(' ');
  return exec.calls.filter(
    (call) =>
      (call.cwd !== main || call.args.join(' ') !== words) && !call.args.includes('--show-scope'),
  );
}
