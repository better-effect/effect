import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../src/lint.plugin.ts';
import { rules } from '../../src/rules/index.ts';
import { rulesOf } from '../harness.ts';
import { MAPPING } from '../../src/mapping.ts';
import type { MappingEntry } from '../../src/mapping/entry-types.ts';

export const FALLBACK = 'migrate-imports/fallbackMember';
export const CALLABLE = 'migrate-imports/fallbackBareMember';
export const READ_WITHOUT_CALL: ReadonlySet<string> = new Set([
  'Clock.currentTimeMillis',
  'Random.next',
  'Random.nextBoolean',
  'Random.nextInt',
  'Duration.zero',
  'Schema.String',
  'Option.some',
  'Option.none',
  'Option.isSome',
  'Option.isNone',
  'Option.match',
  'Option.getOrElse',
  'Option.fromNullishOr',
  'Option.fromUndefinedOr',
  'Option.fromNullOr',
  'Option.getOrUndefined',
  'Option.getOrNull',
]);

export const config: Linter.Config[] = [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { be: { rules: rulesOf(plugin) } },
    rules: Object.fromEntries(
      Object.keys(rules)
        .filter((name) => name.startsWith('migrate-'))
        .map((name) => [`be/${name}`, 'error' as const]),
    ),
  },
];

export const messagesOf = (code: string): readonly Linter.LintMessage[] =>
  new Linter().verify(code, config, 'src/sample.ts');
export const idOf = (message: Linter.LintMessage): string =>
  `${String(message.ruleId).replace('be/', '')}/${String(message.messageId)}`;
export const idsOf = (code: string): readonly string[] => messagesOf(code).map(idOf);

export const rows = MAPPING.filter(
  (entry) =>
    entry.fix === 'auto' &&
    entry.kind === 'value' &&
    entry.member !== '' &&
    entry.rule !== 'migrate-imports' &&
    entry.module !== 'Run' &&
    entry.module !== 'Checks',
);
export const ownerRows = rows.filter((row) => READ_WITHOUT_CALL.has(row.key));
export const silentRows = rows.filter((row) => !READ_WITHOUT_CALL.has(row.key));
export const PIPE_MODULES: ReadonlySet<string> = new Set(['Effect', 'Layer', 'Schedule', 'Stream']);
export const recognisedRows = rows.filter((row) => PIPE_MODULES.has(row.module));
export const unrecognisedRows = silentRows.filter((row) => !PIPE_MODULES.has(row.module));

export type Form = (api: string) => string;
export type Accepts = (messages: readonly Linter.LintMessage[], key: string) => boolean;

export const BARE_FORMS: readonly Form[] = [
  (api) => `export const probed = ${api};`,
  (api) => `ops.map(${api});`,
  (api) => `export const table = { probed: ${api} };`,
];
export const CALL_FORMS: readonly Form[] = [
  (api) => `export const called = ${api}(job);`,
  (api) => `export const piped = pipe(job, ${api});`,
];
export const methodPiped: Form = (api) => `export const piped = job.pipe(${api});`;
export const yielded: Form = (api) => `export function* probed() { return yield* ${api}; }`;

export const asMember = (row: MappingEntry, form: Form): string =>
  `import { ${row.module} } from 'effect'; ${form(row.key)}`;
export const besidePipe = (row: MappingEntry, form: Form): string =>
  `import { pipe, ${row.module} } from 'effect'; ${form(row.key)}`;
export const asNamed = (row: MappingEntry, form: Form): string =>
  `import { ${row.member} as bare } from 'effect/${row.module}'; ${form('bare')}`;

export const isBareReport = (message: Linter.LintMessage): boolean =>
  [FALLBACK, CALLABLE].includes(idOf(message));
export const noFallback: Accepts = (messages) =>
  messages.every((message) => !isBareReport(message));
export const onlyOwner: Accepts = (messages, key) =>
  messages.length === 1 && noFallback(messages, key);
export const onlyFallback: Accepts = (messages, key) =>
  messages.length === 1 &&
  messages.every(
    (message) =>
      isBareReport(message) && message.message.includes(key) && message.fix === undefined,
  );

export function unexpected(
  subjects: readonly MappingEntry[],
  forms: readonly Form[],
  source: (row: MappingEntry, form: Form) => string,
  accepts: Accepts,
): Readonly<Record<string, readonly string[]>> {
  const found: Record<string, readonly string[]> = {};
  for (const row of subjects) {
    for (const form of forms) {
      const code = source(row, form);
      const messages = messagesOf(code);
      if (!accepts(messages, row.key)) found[code] = messages.map(idOf);
    }
  }
  return found;
}

export const LIMIT_MS = 60_000;
