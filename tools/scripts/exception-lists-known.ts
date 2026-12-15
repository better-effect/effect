export interface KnownList {
  readonly file: string;
  readonly name: string;
  readonly removedBy: string;
  readonly rule?: string;
}

const LINT_ROWS = 'packages/lint/src/catalogue/rows.ts';
const LINT_BORROWED = 'packages/lint/src/catalogue/borrowed.ts';
const LINT_GLOBS = 'packages/lint/src/catalogue/globs.ts';

export const KNOWN_LISTS: readonly KnownList[] = Object.freeze(
  [
    { file: 'packages/lint/src/catalogue/rows/naming.ts', name: 'RENAME_DEBT', removedBy: '#3138' },
    { file: LINT_BORROWED, name: 'PARAM_NAMES_DEBT', removedBy: '#2756' },
    { file: LINT_BORROWED, name: 'PREFER_FOR_OF_DEBT', removedBy: '#2748' },
    { file: LINT_GLOBS, name: 'NAME_CLASS_EXEMPT', removedBy: '#3454' },
    { file: 'tools/scripts/api-report-docs.ts', name: 'DOC_GATE_PENDING', removedBy: '#3453' },
    {
      file: LINT_BORROWED,
      name: '[inline list]',
      rule: '@typescript-eslint/method-signature-style',
      removedBy: '#2286',
    },
    {
      file: 'tools/scripts/lint-api-casing-allow.json',
      name: 'lint-api-casing-allow.json',
      removedBy: '#864',
    },
    {
      file: 'tools/scripts/vocabulary-allow.json',
      name: 'vocabulary-allow.json',
      removedBy: '#3452',
    },
    {
      file: 'tools/scripts/clean-room-allow.json',
      name: 'clean-room-allow.json',
      removedBy: '#3467',
    },
    {
      file: 'packages/tools/lint-parity/lint-parity-allow.json',
      name: 'lint-parity-allow.json',
      removedBy: '#3468',
    },
    {
      file: LINT_BORROWED,
      name: 'PINNED_SYNC_FILES',
      rule: '@typescript-eslint/promise-function-async',
      removedBy: '#3469',
    },
    {
      file: LINT_BORROWED,
      name: 'UNREACHABLE_SPEC',
      rule: '@typescript-eslint/require-await',
      removedBy: '#3470',
    },
    {
      file: LINT_BORROWED,
      name: 'CONFIG_FILES',
      rule: 'import/no-default-export',
      removedBy: '#3471',
    },
    {
      file: LINT_BORROWED,
      name: 'PROBE_FILES',
      rule: '@typescript-eslint/prefer-for-of',
      removedBy: '#3472',
    },
    {
      file: LINT_BORROWED,
      name: 'TOOL_SCRIPT_TESTS',
      rule: 'local/no-guard-copy',
      removedBy: '#3473',
    },
    { file: LINT_ROWS, name: 'THROW_FIXTURES', rule: 'no-raw-throw', removedBy: '#3474' },
    { file: LINT_ROWS, name: 'rootOffForRepo', rule: 'kernel-boundary', removedBy: '#3126' },
    { file: LINT_ROWS, name: 'rootOffForRepo', rule: 'no-comments', removedBy: '#3127' },
    { file: LINT_ROWS, name: 'rootOffForRepo', rule: 'suggest-extract', removedBy: '#3128' },
    {
      file: 'packages/lint/src/rules/no-io-outside-op/row.ts',
      name: 'rootOffForRepo',
      rule: 'no-io-outside-op',
      removedBy: '#3130',
    },
  ].map((entry) => Object.freeze(entry)),
);
