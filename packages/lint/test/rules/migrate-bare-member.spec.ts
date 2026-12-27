import { expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../src/lint.plugin.ts';
import { MAPPING } from '../../src/mapping.ts';
import type { MappingEntry } from '../../src/mapping/entry-types.ts';
import { rules } from '../../src/rules/index.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { rulesOf, runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';

const FALLBACK = 'migrate-imports/fallbackMember';
const CALLABLE = 'migrate-imports/fallbackBareMember';
const READ_WITHOUT_CALL: ReadonlySet<string> = new Set([
  'Clock.currentTimeMillis',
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
  'Option.getOrThrow',
  'Option.getOrThrowWith',
]);

const config: Linter.Config[] = [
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

const messagesOf = (code: string): readonly Linter.LintMessage[] =>
  new Linter().verify(code, config, 'src/sample.ts');
const idOf = (message: Linter.LintMessage): string =>
  `${String(message.ruleId).replace('be/', '')}/${String(message.messageId)}`;
const idsOf = (code: string): readonly string[] => messagesOf(code).map(idOf);

const rows = MAPPING.filter(
  (entry) =>
    entry.fix === 'auto' &&
    entry.kind === 'value' &&
    entry.member !== '' &&
    entry.rule !== 'migrate-imports' &&
    entry.module !== 'Run' &&
    entry.module !== 'Checks',
);
const ownerRows = rows.filter((row) => READ_WITHOUT_CALL.has(row.key));
const silentRows = rows.filter((row) => !READ_WITHOUT_CALL.has(row.key));

type Form = (api: string) => string;
type Accepts = (messages: readonly Linter.LintMessage[], key: string) => boolean;

const BARE_FORMS: readonly Form[] = [
  (api) => `export const probed = ${api};`,
  (api) => `ops.map(${api});`,
  (api) => `export const table = { probed: ${api} };`,
];
const CALL_FORMS: readonly Form[] = [
  (api) => `export const called = ${api}(job);`,
  (api) => `export const piped = job.pipe(${api});`,
  (api) => `export const piped = pipe(job, ${api});`,
];
const yielded: Form = (api) => `export function* probed() { return yield* ${api}; }`;

const asMember = (row: MappingEntry, form: Form): string =>
  `import { ${row.module} } from 'effect'; ${form(row.key)}`;
const besidePipe = (row: MappingEntry, form: Form): string =>
  `import { pipe, ${row.module} } from 'effect'; ${form(row.key)}`;
const asNamed = (row: MappingEntry, form: Form): string =>
  `import { ${row.member} as bare } from 'effect/${row.module}'; ${form('bare')}`;

const isBareReport = (message: Linter.LintMessage): boolean =>
  [FALLBACK, CALLABLE].includes(idOf(message));
const noFallback: Accepts = (messages) => messages.every((message) => !isBareReport(message));
const onlyOwner: Accepts = (messages, key) => messages.length === 1 && noFallback(messages, key);
const onlyFallback: Accepts = (messages, key) =>
  messages.length === 1 &&
  messages.every(
    (message) =>
      isBareReport(message) && message.message.includes(key) && message.fix === undefined,
  );

function unexpected(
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

const LIMIT_MS = 60_000;

it(
  '[BMU-01] [regression] a bare member that its owner leaves alone gets one fallbackMember with no fix',
  () => {
    expect(unexpected(silentRows, BARE_FORMS, asMember, onlyFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-02] [regression] a bare member that its owner rewrites keeps its one owner report',
  () => {
    expect(ownerRows).toHaveLength(READ_WITHOUT_CALL.size);
    expect(unexpected(ownerRows, BARE_FORMS, asMember, onlyOwner)).toStrictEqual({});
  },
  LIMIT_MS,
);

it('[BMU-03] [regression] Data.Error and Data.Class as a superclass keep the report of migrate-tagged-error', () => {
  const sources = [
    "import { Data } from 'effect'; export class Probed extends Data.Error {}",
    "import { Data } from 'effect'; export class Probed extends Data.Class {}",
    "import { Error as Bare } from 'effect/Data'; export class Probed extends Bare {}",
    "import { Class as Bare } from 'effect/Data'; export class Probed extends Bare {}",
  ];
  for (const ids of sources.map(idsOf)) {
    expect(ids).not.toContain(FALLBACK);
    expect(ids.some((id) => id.startsWith('migrate-tagged-error/'))).toBe(true);
  }
});

it('[BMU-04] [regression] Data.Error as a constant and Data.TaggedError as a superclass get one fallbackMember', () => {
  const constant = "import { Data } from 'effect'; export const probed = Data.Error;";
  const superclass =
    "import { Data } from 'effect'; export class Probed extends Data.TaggedError {}";
  for (const ids of [constant, superclass].map(idsOf)) {
    expect(ids.filter((id) => id === FALLBACK)).toStrictEqual([FALLBACK]);
  }
});

it(
  '[BMU-05] [regression] a called or piped member gets no fallbackMember',
  () => {
    expect(unexpected(rows, CALL_FORMS, besidePipe, noFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

it('[BMU-08] a member passed to an Effect call is reported at that member', () => {
  const code = "import { Effect } from 'effect'; Effect.forEach(ids, Effect.succeed);";
  const places = messagesOf(code)
    .filter((message) => idOf(message) === CALLABLE)
    .map((message) => code.slice(message.column - 1, (message.endColumn ?? 1) - 1));
  expect(places).toStrictEqual(['Effect.succeed']);
});

it('[BMU-09] a value export of a named import gets one fallbackBareMember', () => {
  const ids = idsOf("import { ignore } from 'effect/Effect'; export { ignore };");
  expect(ids.filter((id) => id === CALLABLE)).toStrictEqual([CALLABLE]);
});

it(
  '[BMU-10] [regression] yield* of a member that its owner leaves alone gets one fallbackMember',
  () => {
    expect(unexpected(silentRows, [yielded], asMember, onlyFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-11] [regression] yield* of a member that its owner rewrites keeps the owner report',
  () => {
    expect(unexpected(ownerRows, [yielded], asMember, onlyOwner)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-12] [regression] every bare member as a named import gets one fallbackMember with no fix',
  () => {
    expect(unexpected(rows, BARE_FORMS, asNamed, onlyFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

const MEMBER_CLOCK = "import { Clock, Effect } from 'effect';";
const NAMED_CLOCK =
  "import { Effect } from 'effect'; import { currentTimeMillis } from 'effect/Clock';";

it('[BMU-13] [regression] yield* of the clock in an Effect generator gets no fallbackMember', () => {
  const sources = [
    `${MEMBER_CLOCK} export const u = Effect.gen(function* () { return yield* Clock.currentTimeMillis; });`,
    `${NAMED_CLOCK} export const u = Effect.gen(function* () { return yield* currentTimeMillis; });`,
    `${NAMED_CLOCK} export const u = Effect.fn('u')(function* () { return yield* currentTimeMillis; });`,
  ];
  for (const ids of sources.map(idsOf)) {
    expect(ids).not.toContain(FALLBACK);
    expect(ids.length).toBeGreaterThan(0);
  }
});

it('[BMU-14] [regression] the clock as a plain value in an Effect generator gets a fallbackMember', () => {
  const sources = [
    `${MEMBER_CLOCK} export const u = Effect.gen(function* () { const read = Clock.currentTimeMillis; return yield* read; });`,
    `${NAMED_CLOCK} export const u = Effect.gen(function* () { const read = currentTimeMillis; return yield* read; });`,
  ];
  for (const ids of sources.map(idsOf)) expect(ids).toContain(FALLBACK);
});

const TWO_ARGUMENTS: ReadonlySet<string> = new Set([
  'Effect.map',
  'Effect.tap',
  'Effect.as',
  'Effect.andThen',
  'Effect.flatMap',
  'Effect.catchTags',
  'Effect.catch',
  'Effect.orElseSucceed',
  'Effect.catchAll',
  'Effect.mapError',
  'Effect.catchCause',
  'Effect.forEach',
  'Effect.race',
  'Effect.timeoutOrElse',
  'Effect.timeout',
  'Effect.retry',
  'Effect.repeat',
  'Effect.acquireRelease',
  'Effect.ensuring',
  'Cache.makeWith',
  'Cache.get',
  'Cache.invalidate',
  'Context.Reference',
  'Layer.succeed',
  'Layer.sync',
  'Layer.effect',
  'Layer.provide',
  'Layer.provideMerge',
  'Layer.merge',
  'Function.pipe',
]);
const THREE_ARGUMENTS: ReadonlySet<string> = new Set([
  'Effect.provideService',
  'Effect.filterOrFail',
  'Effect.catchTag',
  'Effect.acquireUseRelease',
]);

function argumentCount(key: string): number {
  if (THREE_ARGUMENTS.has(key)) return 3;
  return TWO_ARGUMENTS.has(key) ? 2 : 1;
}

function isFixedAsCall(row: MappingEntry, source: typeof asMember): boolean {
  const names = ['first', 'second', 'third'].slice(0, argumentCount(row.key)).join(', ');
  const code = source(row, (api) => `export const called = (${names}) => ${api}(${names});`);
  return messagesOf(code).some(
    (message) => message.fix !== undefined && message.ruleId === `be/${row.rule}`,
  );
}

function isToldToCall(row: MappingEntry, source: typeof asMember): boolean {
  const code = source(row, (api) => `export const probed = ${api};`);
  return messagesOf(code).some((message) => idOf(message) === CALLABLE);
}

it(
  '[BMU-30] a member is told to be called exactly when its owner rewrites a call that passes its arguments on',
  () => {
    const told = silentRows.filter((row) => isToldToCall(row, asMember));
    const fixed = silentRows.filter((row) => isFixedAsCall(row, asMember));
    expect(told.map((row) => row.key)).toStrictEqual(fixed.map((row) => row.key));
    expect(told.length).toBeGreaterThan(0);
  },
  LIMIT_MS,
);

it(
  '[BMU-31] a named import is told to be called exactly when its owner rewrites such a call',
  () => {
    const told = rows.filter((row) => isToldToCall(row, asNamed));
    const fixed = rows.filter((row) => isFixedAsCall(row, asNamed));
    expect(told.map((row) => row.key)).toStrictEqual(fixed.map((row) => row.key));
    expect(told.length).toBeGreaterThan(0);
  },
  LIMIT_MS,
);

it('[BMU-32] the report says that only a call migrates and how to write it', () => {
  const messages = messagesOf("import { Effect } from 'effect'; ops.map(Effect.ignore);");
  expect(messages.map((message) => message.message)).toStrictEqual([
    '`Effect.ignore` is used as a value, and only a call of it migrates automatically. Fix: Write an arrow function that calls `Effect.ignore` with all its arguments, then run `better-effect check --fix` again; see `#error-handling`',
  ]);
});

it('[BMU-33] [regression] a member whose call does not migrate keeps the hand rewrite', () => {
  const messages = messagesOf("import { Data } from 'effect'; ops.map(Data.Error);");
  expect(messages.map((message) => message.message)).toStrictEqual([
    '`Data.Error` has no automatic migration. Fix: Rewrite `Data.Error` by hand; see `#tagged-errors`',
  ]);
});

it('[BMU-34] [regression] a position that takes no function keeps the hand rewrite', () => {
  const sources = [
    'export function* probed() { return yield* Effect.ignore; }',
    'export class Probed extends Effect.ignore {}',
    'export const probed = new Effect.ignore();',
    'export const probed = Effect.ignore.name;',
  ];
  for (const code of sources) {
    expect(idsOf(`import { Effect } from 'effect'; ${code}`)).toStrictEqual([FALLBACK]);
  }
});

const CONTEXT = "import { Context } from 'effect';";
const REFERENCE = "import type { Reference } from 'effect/Context';";
const IGNORE = "import { ignore } from 'effect/Effect';";
const STRUCT = "import type { Struct } from 'effect/Schema';";
const SCHEMA = "import { Schema } from 'effect';";
const errors = [report('fallbackMember')];
const callable = [report('fallbackBareMember')];

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  {
    valid: [
      {
        name: '[BMU-07] [regression] typeof of a member',
        code: "import { Effect } from 'effect'; type Ignore = typeof Effect.ignore;",
      },
      {
        name: '[BMU-15] [regression] typeof of a named import',
        code: `${IGNORE} type Ignore = typeof ignore;`,
      },
      {
        name: '[BMU-16] [regression] named type reference',
        code: `${REFERENCE} type Level = Reference<number>;`,
      },
      {
        name: '[BMU-17] [regression] interface extends',
        code: `${CONTEXT} interface Port extends Context.Service<Port, Shape> {}`,
      },
      {
        name: '[BMU-18] [regression] class implements',
        code: `${CONTEXT} class Local implements Context.Service<Local, Shape> {}`,
      },
      {
        name: '[BMU-19] [regression] export type',
        code: `${REFERENCE} export type { Reference };`,
      },
      {
        name: '[BMU-20] [regression] export with an inline type',
        code: `${REFERENCE} export { type Reference };`,
      },
      {
        name: '[BMU-24] [regression] nested type reference',
        code: `${STRUCT} type Fields = Struct.Fields;`,
      },
      {
        name: '[BMU-25] [regression] typeof of a nested name',
        code: `${STRUCT} type Fields = typeof Struct.fields;`,
      },
      {
        name: '[BMU-26] [regression] interface extends a nested name',
        code: `${STRUCT} interface Port extends Struct.Fields {}`,
      },
      {
        name: '[BMU-27] [regression] interface extends a nested member',
        code: `${SCHEMA} interface Port extends Schema.Struct.Fields {}`,
      },
      {
        name: '[BMU-28] [regression] class implements a nested member',
        code: `${SCHEMA} class Local implements Schema.Struct.Fields {}`,
      },
    ],
    invalid: [
      {
        name: '[BMU-06] named import',
        code: `${IGNORE} export const u = ignore;`,
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-21] renamed import',
        code: "import { Effect as Fx } from 'effect'; export const u = Fx.ignore;",
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-22] namespace import',
        code: "import * as Effect from 'effect/Effect'; export const u = Effect.ignore;",
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-23] [regression] named import of an Option member',
        code: "import { none } from 'effect/Option'; export const u = none;",
        errors,
        output: null,
      },
      {
        name: '[BMU-29] [regression] nested value read',
        code: "import { Struct } from 'effect/Schema'; export const u = Struct.name;",
        errors,
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
