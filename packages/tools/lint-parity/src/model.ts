import path from 'node:path';

export type HostName = 'rslint' | 'eslint' | 'oxlint';

export type RunMode = 'lint' | 'fix';

export type FixtureName = 'migrate' | 'recommended';

export interface ParityFinding {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly col: number;
}

export interface ParityDifference {
  readonly finding: ParityFinding;
  readonly presentIn: readonly HostName[];
  readonly missingIn: readonly HostName[];
}

export interface ParityReport {
  readonly identical: boolean;
  readonly differences: readonly ParityDifference[];
}

export type FileTree = Readonly<Record<string, string>>;

export interface AllowList {
  readonly typedOnly: {
    readonly note: string;
    readonly absentIn: readonly HostName[];
    readonly rules: readonly string[];
  };
  readonly hostSpecificIds: readonly { readonly rule: string; readonly note: string }[];
}

export const HOSTS: readonly HostName[] = Object.freeze(['rslint', 'eslint', 'oxlint']);

export const REPO_ROOT: string = Object.freeze(path.resolve(import.meta.dirname, '../../../..'));

export const REPO_NODE_MODULES: string = Object.freeze(path.join(REPO_ROOT, 'node_modules'));

export const LINT_ENTRY: string = Object.freeze(path.join(REPO_ROOT, 'packages/lint/src/index.ts'));

export const OXLINT_PRESET_DIR: string = Object.freeze(
  path.join(REPO_ROOT, 'packages/lint/presets/oxlint'),
);

export const PLUGIN_PREFIX = '@better-effect';

export const PRESET_OF: Readonly<Record<FixtureName, string>> = Object.freeze({
  migrate: 'migrate-from-effect',
  recommended: 'recommended',
});

export const MAX_OUTPUT = Object.freeze(64 * 1024 * 1024);

export const MAX_FIX_PASSES = Object.freeze(5);

export const FIXTURE_ROOT: string = Object.freeze(
  path.join(REPO_ROOT, 'tools/fixtures/lint-parity'),
);

export const ALLOW_LIST_FILE: string = Object.freeze(
  path.resolve(import.meta.dirname, '../lint-parity-allow.json'),
);
