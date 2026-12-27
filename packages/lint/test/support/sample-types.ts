const OP = "import('@better-effect/core').Op";

export const SAMPLE_TYPES: Readonly<Record<string, string>> = {
  'migrate-cache/autoMemo': `declare const lookup: (key: string) => ${OP}<string, never>;`,
  'migrate-cache/autoMemoHoist': `declare const lookup: (key: string) => ${OP}<string, never>;`,
  'migrate-error-handling/autoRecover': `declare const x: ${OP}<string, { readonly name: 'A' }>;`,
  'migrate-error-handling/autoRecoverFail': `declare const x: ${OP}<string, { readonly name: 'A' }>;`,
  'migrate-resources/autoFinalizer': `declare const openFile: ${OP}<{ readonly end: () => void }, never>;`,
  'migrate-resources/autoResource': `declare const openFile: ${OP}<{ readonly close: () => void }, never>;`,
  'migrate-schedule/suggestRetryOnValue': [
    'declare class Retryable extends Error {',
    "  readonly name: 'Retryable';",
    '  readonly outcome: string;',
    '  constructor(fields: { readonly outcome: unknown });',
    '}',
  ].join('\n'),
};
