import { NO_PUSH_URL } from './constants.ts';
import type { Environment } from './model.ts';

export const GH_EMPTY_FOLDER = 'gh-empty';
export const CLEARED_TOKENS: readonly string[] = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN']);
export interface DeniedVariables {
  readonly names: readonly string[];
  readonly prefixes: readonly string[];
}
export const NO_DENIED: DeniedVariables = Object.freeze({
  names: Object.freeze([]),
  prefixes: Object.freeze([]),
});
const TOOL_NAMES: readonly string[] = Object.freeze(['NX_WORKSPACE_ROOT_PATH']);
const EDITOR_NAMES: readonly string[] = Object.freeze([
  'VSCODE_IPC_HOOK',
  'VSCODE_IPC_HOOK_CLI',
  'VSCODE_GIT_IPC_HANDLE',
]);
export const DENIED_NAMES: readonly string[] = Object.freeze([...TOOL_NAMES, ...EDITOR_NAMES]);
const DENIED_PREFIXES: readonly string[] = Object.freeze(['VSCODE_IPC_']);

export function deniedNamesOf(extra: DeniedVariables = NO_DENIED): readonly string[] {
  return [...TOOL_NAMES, ...extra.names, ...EDITOR_NAMES];
}

export function deniedName(name: string, extra: DeniedVariables = NO_DENIED): boolean {
  return (
    deniedNamesOf(extra).includes(name) ||
    [...DENIED_PREFIXES, ...extra.prefixes].some((prefix) => name.startsWith(prefix))
  );
}

export function withoutDenied(base: Environment, extra: DeniedVariables = NO_DENIED): Environment {
  return Object.fromEntries(Object.entries(base).filter(([name]) => !deniedName(name, extra)));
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

export function guardedEnv(
  base: Environment,
  ghConfigDir: string,
  extra: DeniedVariables = NO_DENIED,
): Environment {
  return {
    ...withoutDenied(base, extra),
    ...guardVariables(ghConfigDir),
    GH_TOKEN: undefined,
    GITHUB_TOKEN: undefined,
  };
}
