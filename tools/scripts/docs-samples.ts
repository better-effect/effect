import { notImplemented } from '@better-effect/kernel';

export type SampleRule = 'copied-result-switch' | 'placeholder-op-name';

export interface SampleFinding {
  readonly file: string;
  readonly line: number;
  readonly rule: SampleRule;
}

export interface SampleReport {
  readonly checked: readonly string[];
  readonly findings: readonly SampleFinding[];
}

export const SAMPLE_PAGES: readonly string[] = ['docs/**/*.md', 'packages/*/README.md'];

export const SAMPLE_SOURCES: readonly string[] = ['docs/**/*.ts', 'docs/**/*.tsx'];

export const SKIPPED_SAMPLE_PREFIXES: readonly string[] = [
  'docs/architecture/',
  'docs/migration/exports/',
];

export const SWITCH_EXEMPT_PREFIXES: readonly string[] = ['docs/specs/'];

export const FULL_SWITCH_ALLOWANCES: ReadonlyMap<string, number> = new Map([
  ['docs/conversion/C07-effect-ai-01.md', 1],
  ['docs/conversion/P01-docs-v4.md', 1],
]);

export const SAMPLE_LANGUAGES: ReadonlyMap<string, string> = new Map([
  ['ts', '.ts'],
  ['typescript', '.ts'],
  ['mts', '.mts'],
  ['tsx', '.tsx'],
  ['js', '.js'],
  ['javascript', '.js'],
  ['mjs', '.mjs'],
  ['jsx', '.jsx'],
]);

export const RESULT_KINDS: readonly string[] = ['ok', 'failure', 'defect', 'aborted'];

export const NAMED_BUILDERS: readonly string[] = ['op', 'traced'];

export const PLACEHOLDER_OP_NAME = 'name';

export const RULE_MESSAGES: Readonly<Record<SampleRule, string>> = {
  'copied-result-switch':
    'a switch over all four result kinds is a copy: use use() in an op, unwrap() in a script or a test, or one edge helper such as toResponse',
  'placeholder-op-name': `"${PLACEHOLDER_OP_NAME}" is a placeholder: give the op a descriptive name, such as 'loadUser'`,
};

export const checkDocSamples: (root: string) => SampleReport = notImplemented;
