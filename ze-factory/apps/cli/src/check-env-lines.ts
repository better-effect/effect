import { DEFAULT_SHELL, shellKindOf } from '@better-effect/zf-sessions';
import type { Environment } from '@better-effect/zf-model';
import { lineOf } from './check-line.ts';
import type { CheckLine } from './check-line.ts';

export const SHELL_FIX = 'start the runner from zsh, bash or fish';
export const ENV_FIX =
  'unset NX_WORKSPACE_ROOT_PATH, then start the director from a plain terminal and not from a tool that sets it';

export function cleanEnvironmentLine(env: Environment): CheckLine {
  const name = 'clean environment';
  const root = env['NX_WORKSPACE_ROOT_PATH'];
  return root === undefined || root === ''
    ? lineOf('1b', name, 'OK', 'NX_WORKSPACE_ROOT_PATH is not set')
    : lineOf(
        '1b',
        name,
        'FAIL',
        'NX_WORKSPACE_ROOT_PATH is set, so every nx run of a worktree would build the clone it names',
        ENV_FIX,
      );
}

export function shellLine(env: Environment): CheckLine {
  const name = 'shell';
  const given = env['SHELL'];
  const shellPath = given === undefined || given === '' ? DEFAULT_SHELL : given;
  const kind = shellKindOf(shellPath);
  return kind === undefined
    ? lineOf(
        '1c',
        name,
        'FAIL',
        `$SHELL is ${shellPath}; the runner types posix or fish lines`,
        SHELL_FIX,
      )
    : lineOf('1c', name, 'OK', `${shellPath.split('/').pop() ?? shellPath} (${kind})`);
}
