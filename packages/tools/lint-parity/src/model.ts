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

export const HOSTS: readonly HostName[] = Object.freeze(['rslint', 'eslint', 'oxlint']);

export interface ParityPlaces {
  readonly nodeModules: string;
  readonly manifest: string;
  readonly lintEntry: string;
  readonly oxlintPresets: string;
}

export const PLUGIN_PREFIX = '@better-effect';

export const PRESET_OF: Readonly<Record<FixtureName, string>> = Object.freeze({
  migrate: 'migrate-from-effect',
  recommended: 'recommended',
});

export const MAX_OUTPUT = Object.freeze(64 * 1024 * 1024);

export const MAX_FIX_PASSES = Object.freeze(5);
