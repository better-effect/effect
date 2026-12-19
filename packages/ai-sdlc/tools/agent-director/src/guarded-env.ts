import { NO_PUSH_URL } from './constants.ts';
import type { Environment } from './model.ts';

export const GH_EMPTY_FOLDER = 'gh-empty';
export const CLEARED_TOKENS: readonly string[] = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN']);
export const DENIED_NAMES: readonly string[] = Object.freeze([
  'NX_WORKSPACE_ROOT_PATH',
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SSE_PORT',
  'VSCODE_IPC_HOOK',
  'VSCODE_IPC_HOOK_CLI',
  'VSCODE_GIT_IPC_HANDLE',
]);
const DENIED_PREFIXES: readonly string[] = Object.freeze(['CLAUDE_CODE_', 'VSCODE_IPC_']);

export function deniedName(name: string): boolean {
  return DENIED_NAMES.includes(name) || DENIED_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export function withoutDenied(base: Environment): Environment {
  return Object.fromEntries(Object.entries(base).filter(([name]) => !deniedName(name)));
}

export function guardVariables(ghConfigDir: string): Readonly<Record<string, string>> {
  return Object.freeze({
    GH_CONFIG_DIR: ghConfigDir,
    GH_PROMPT_DISABLED: '1',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'remote.origin.pushurl',
    GIT_CONFIG_VALUE_0: NO_PUSH_URL,
  });
}

export function guardedEnv(base: Environment, ghConfigDir: string): Environment {
  return {
    ...withoutDenied(base),
    ...guardVariables(ghConfigDir),
    GH_TOKEN: undefined,
    GITHUB_TOKEN: undefined,
  };
}
