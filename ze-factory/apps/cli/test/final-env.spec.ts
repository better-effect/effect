import { describe, expect, it } from '@rstest/core';
import { environmentOf } from '@better-effect/zf-host-node/internal/exec-run.ts';
import { cleanEnvironmentLine } from '../src/checks.ts';
import {
  deniedName,
  guardedEnv,
  NO_DENIED,
  withoutDenied,
} from '@better-effect/zf-model/internal/guarded-env.ts';
import { CLAUDE_DENIED } from '@better-effect/zf-harness-claude/internal/claude.ts';
import { deniedOf } from '@better-effect/zf-harness-contract/internal/contract.ts';
import {
  envLine,
  jobUnset,
  keyVariablesOf,
} from '@better-effect/zf-sessions/internal/session-env.ts';
import { prepareEnv } from '@better-effect/zf-worktrees/internal/prepare.ts';
import { gateEnv } from '@better-effect/zf-gates/internal/gate-parse.ts';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';

const LEAKY = {
  PATH: '/bin',
  HOME: '/home/o',
  NX_WORKSPACE_ROOT_PATH: '/main',
  CLAUDECODE: '1',
  CLAUDE_CODE_ENTRYPOINT: 'cli',
  CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/socket',
  CLAUDE_CODE_MESSAGING_TOKEN: 'secret',
  CLAUDE_CODE_SESSION_ID: 'abc',
  CLAUDE_CODE_FUTURE_NAME: 'x',
  CLAUDE_CONFIG_DIR: '/home/o/.claude-work',
  VSCODE_IPC_HOOK_CLI: '/tmp/vscode',
  GH_TOKEN: 'gh-secret',
  GITHUB_TOKEN: 'gh-secret-2',
};
const DENIED = [
  'NX_WORKSPACE_ROOT_PATH',
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_FUTURE_NAME',
  'VSCODE_IPC_HOOK_CLI',
];

describe('final review environment: unit tests generated from this BDD description: Given an environment that holds the Nx root, the Claude Code messaging variables and the gh tokens, When the pane line, the gates, the prepare steps and every exec of the director build their environment, Then none of them carries the Nx root or a messaging variable, gh has no login in the gates and the prepare, and the start refuses a set Nx root', () => {
  it('[FEN-01] deniedName matches the exact names and the prefixes and keeps the auth folder of the harness', () => {
    for (const name of DENIED) expect(deniedName(name, CLAUDE_DENIED)).toBe(true);
    for (const name of ['PATH', 'HOME', 'CLAUDE_CONFIG_DIR', 'NX_DAEMON', 'NX_CACHE_DIRECTORY']) {
      expect(deniedName(name, CLAUDE_DENIED)).toBe(false);
    }
  });

  it('[FEN-02] withoutDenied removes every denied name and nothing else', () => {
    const kept = withoutDenied(LEAKY, CLAUDE_DENIED);
    for (const name of DENIED) expect(kept).not.toHaveProperty(name);
    expect(kept).toMatchObject({
      PATH: '/bin',
      HOME: '/home/o',
      CLAUDE_CONFIG_DIR: '/home/o/.claude-work',
    });
  });

  it('[FEN-03] guardedEnv clears the tokens, points gh at an empty folder and guards the push', () => {
    const guarded = guardedEnv(LEAKY, '/empty', CLAUDE_DENIED);
    expect(guarded['GH_TOKEN']).toBeUndefined();
    expect(guarded['GITHUB_TOKEN']).toBeUndefined();
    expect(guarded).toMatchObject({
      GH_CONFIG_DIR: '/empty',
      GH_PROMPT_DISABLED: '1',
      GIT_CONFIG_VALUE_0: 'no-push://agent-director',
    });
    expect(guarded).not.toHaveProperty('NX_WORKSPACE_ROOT_PATH');
  });

  it('[FEN-04] every exec of the director drops the denied names of its base and keeps an explicit patch', () => {
    const env = environmentOf(LEAKY, { NX_DAEMON: 'false' }, CLAUDE_DENIED);
    for (const name of DENIED) expect(env).not.toHaveProperty(name);
    expect(env).toMatchObject({ PATH: '/bin', NX_DAEMON: 'false', NO_COLOR: '1' });
  });

  it('[FEN-05] the gate environment has neither the Nx root nor a token and pins the cache of the main clone', () => {
    const env = gateEnv(LEAKY, '/main', '.nx/cache', CLAUDE_DENIED);
    for (const name of DENIED) expect(env).not.toHaveProperty(name);
    expect(env['GH_TOKEN']).toBeUndefined();
    expect(env).toMatchObject({
      NX_CACHE_DIRECTORY: '/main/.nx/cache',
      GH_CONFIG_DIR: '/main/.nx/cache/gh-empty',
    });
  });

  it('[FEN-06] the prepare environment has no token, no gh login and a guarded push', () => {
    const env = prepareEnv('/main', '.nx/cache');
    expect(env['GH_TOKEN']).toBeUndefined();
    expect(env['GITHUB_TOKEN']).toBeUndefined();
    expect(env).toMatchObject({
      GH_CONFIG_DIR: '/main/.nx/cache/gh-empty',
      GIT_CONFIG_VALUE_0: 'no-push://agent-director',
    });
  });

  it('[FEN-07] the pane line of a worker and the job unset list unset every denied name', () => {
    const unset = keyVariablesOf(fakeHarnesses({}));
    const line = envLine({ env: { NX_DAEMON: 'false' }, unset, nonce: 'n', shell: 'posix' });
    for (const name of [
      'NX_WORKSPACE_ROOT_PATH',
      'CLAUDECODE',
      'CLAUDE_CODE_MESSAGING_SOCKET',
      'CLAUDE_CODE_MESSAGING_TOKEN',
      'CLAUDE_CODE_SESSION_ID',
    ]) {
      expect(line).toContain(name);
      expect(jobUnset(fakeHarnesses({}))).toContain(name);
    }
    expect(line).not.toContain('CLAUDE_CONFIG_DIR');
  });

  it('[FEN-08] check 1b fails when the Nx root is set and passes when it is not set or empty', () => {
    expect(cleanEnvironmentLine({ NX_WORKSPACE_ROOT_PATH: '/main' })).toMatchObject({
      id: '1b',
      level: 'FAIL',
      stops: true,
    });
    expect(cleanEnvironmentLine({})).toMatchObject({ id: '1b', level: 'OK' });
    expect(cleanEnvironmentLine({ NX_WORKSPACE_ROOT_PATH: '' })).toMatchObject({ level: 'OK' });
  });

  it('[FEN-09] withoutDenied with the Claude list removes CLAUDECODE and CLAUDE_CODE_X and keeps ANTHROPIC_API_KEY (valid)', () => {
    const kept = withoutDenied({ ...LEAKY, ANTHROPIC_API_KEY: 'k' }, CLAUDE_DENIED);
    expect(kept).not.toHaveProperty('CLAUDECODE');
    expect(kept).not.toHaveProperty('CLAUDE_CODE_FUTURE_NAME');
    expect(kept).toHaveProperty('ANTHROPIC_API_KEY', 'k');
  });

  it('[FEN-10] with no harness list the Claude names stay and the editor and Nx names still go (invalid)', () => {
    const kept = withoutDenied(LEAKY, NO_DENIED);
    expect(kept).toHaveProperty('CLAUDECODE', '1');
    expect(kept).toHaveProperty('CLAUDE_CODE_FUTURE_NAME', 'x');
    expect(kept).not.toHaveProperty('VSCODE_IPC_HOOK_CLI');
    expect(kept).not.toHaveProperty('NX_WORKSPACE_ROOT_PATH');
    expect(deniedName('CLAUDECODE')).toBe(false);
  });

  it('[FEN-11] deniedOf of no list is empty, keeps the order and drops a repeated name and prefix (exceptional)', () => {
    expect(deniedOf([])).toStrictEqual(NO_DENIED);
    const union = deniedOf([
      { names: ['B', 'A'], prefixes: ['P_'] },
      { names: ['A', 'C'], prefixes: ['P_', 'Q_'] },
    ]);
    expect(union).toStrictEqual({ names: ['B', 'A', 'C'], prefixes: ['P_', 'Q_'] });
  });
});
