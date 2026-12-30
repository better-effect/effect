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
const PIPE_MODULES: ReadonlySet<string> = new Set(['Effect', 'Layer', 'Schedule', 'Stream']);
const recognisedRows = rows.filter((row) => PIPE_MODULES.has(row.module));
const unrecognisedRows = silentRows.filter((row) => !PIPE_MODULES.has(row.module));

type Form = (api: string) => string;
type Accepts = (messages: readonly Linter.LintMessage[], key: string) => boolean;

const BARE_FORMS: readonly Form[] = [
  (api) => `export const probed = ${api};`,
  (api) => `ops.map(${api});`,
  (api) => `export const table = { probed: ${api} };`,
];
const CALL_FORMS: readonly Form[] = [
  (api) => `export const called = ${api}(job);`,
  (api) => `export const piped = pipe(job, ${api});`,
];
const methodPiped: Form = (api) => `export const piped = job.pipe(${api});`;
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
  '[BMU-02] a bare member that its owner rewrites keeps its one owner report',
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
  '[BMU-05] [regression] a called member or an argument of a recognised pipe gets no fallbackMember',
  () => {
    expect(unexpected(rows, CALL_FORMS, besidePipe, noFallback)).toStrictEqual({});
    expect(unexpected(recognisedRows, [methodPiped], besidePipe, noFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-3760-1] an unrecognised method pipe argument that its owner leaves alone gets one fallbackMember',
  () => {
    expect(unexpected(unrecognisedRows, [methodPiped], asMember, onlyFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-3760-2] [regression] a method pipe argument that its owner rewrites keeps the owner report',
  () => {
    expect(unexpected(ownerRows, [methodPiped], asMember, onlyOwner)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-3760-3] a named import as a method pipe argument gets one fallbackMember',
  () => {
    expect(unexpected(rows, [methodPiped], asNamed, onlyFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

const DURATION = "import { Duration } from 'effect';";
const BOTH = "import { Duration, Effect } from 'effect';";
const ON_DURATION = `${CALLABLE} Duration.toMillis`;

const placeOf = (code: string, message: Linter.LintMessage): string =>
  `${idOf(message)} ${code.slice(message.column - 1, (message.endColumn ?? 1) - 1)}`;
const placesOf = (code: string, rule: string): readonly string[] =>
  messagesOf(code)
    .map((message) => placeOf(code, message))
    .filter((place) => place.startsWith(rule));

it('[BMU-3760-4] [regression] an argument of a recognised pipe keeps its one manualPipeArg', () => {
  const places = placesOf(`${BOTH} job.pipe(Effect.map(f), Duration.toMillis);`, '');
  expect(places.filter((place) => place.endsWith(' Duration.toMillis'))).toStrictEqual([
    'migrate-pipe/manualPipeArg Duration.toMillis',
  ]);
});

it('[BMU-3760-9] a pipe that only an Effect with no import would recognise is reported at the member', () => {
  const code = `${DURATION} job.pipe(Effect.map(f), Duration.toMillis);`;
  expect(placesOf(code, '')).toStrictEqual([ON_DURATION]);
});

it('[BMU-3760-10] a method pipe argument with no import gets one fallbackBareMember', () => {
  expect(placesOf('job.pipe(Effect.ignore);', '')).toStrictEqual([`${CALLABLE} Effect.ignore`]);
  expect(placesOf('job.pipe(Duration.toMillis);', '')).toStrictEqual([ON_DURATION]);
});

const HIDERS: readonly ((name: string, body: string) => string)[] = [
  (name, body) => `export function probed(${name}) { return ${body}; }`,
  (name, body) => `export function probed() { const ${name} = own; return ${body}; }`,
  (name, body) => `export function probed() { if (on) { var ${name} = own; } return ${body}; }`,
  (name, body) => `export function probed() { enum ${name} { map, toMillis } return ${body}; }`,
  (name, body) =>
    `namespace Probed { namespace ${name} { export const map = own; } export const probed = ${body}; }`,
];

it('[BMU-3760-11] a local name that hides Effect leaves the pipe unrecognised', () => {
  for (const hide of HIDERS) {
    const code = `${BOTH} ${hide('Effect', 'job.pipe(Effect.map(f), Duration.toMillis)')}`;
    expect(placesOf(code, CALLABLE), code).toStrictEqual([ON_DURATION]);
  }
});

it('[BMU-3760-12] [regression] a local name that hides Duration gets no fallbackMember', () => {
  for (const hide of HIDERS) {
    const code = `${BOTH} ${hide('Duration', 'job.pipe(Duration.toMillis)')}`;
    expect(placesOf(code, FALLBACK), code).toStrictEqual([]);
    expect(placesOf(code, CALLABLE), code).toStrictEqual([]);
  }
});

it('[BMU-3760-13] nested pipes get one report for each place', () => {
  const inner = `${BOTH} job.pipe(other.pipe(Duration.toMillis), Effect.map(f));`;
  expect(placesOf(inner, CALLABLE)).toStrictEqual([ON_DURATION]);
  expect(placesOf(inner, 'migrate-pipe/')).toStrictEqual([
    'migrate-pipe/manualPipeArg other.pipe(Duration.toMillis)',
  ]);
  const outer = `${BOTH} job.pipe(Duration.toMillis, other.pipe(Effect.map(f)));`;
  expect(placesOf(outer, CALLABLE)).toStrictEqual([ON_DURATION]);
  expect(placesOf(outer, 'migrate-pipe/')).toStrictEqual([
    'migrate-pipe/autoPipe other.pipe(Effect.map(f))',
  ]);
});

it('[BMU-3760-14] a wrapper around the pipe, its receiver or the member keeps the one report', () => {
  const uses = [
    'job!.pipe(Duration.toMillis);',
    '(job as Job).pipe(Duration.toMillis);',
    '(job satisfies Job).pipe(Duration.toMillis);',
    'job.pipe?.(Duration.toMillis);',
    '(job.pipe)(Duration.toMillis);',
    'job.pipe((Duration.toMillis));',
    'own(job.pipe(Duration.toMillis));',
    'job.pipe(Duration.toMillis).pipe(own);',
  ];
  for (const use of uses) {
    expect(placesOf(`${DURATION} ${use}`, ''), use).toStrictEqual([ON_DURATION]);
  }
});

it('[BMU-3760-15] [regression] a wrapped argument or a computed pipe keeps its one fallbackBareMember', () => {
  const uses = [
    'job.pipe(Duration.toMillis as Step);',
    'job.pipe(Duration.toMillis!);',
    'job.pipe(Duration.toMillis satisfies Step);',
    'job.pipe(Duration?.toMillis);',
    'job.pipe(void Duration.toMillis);',
    'job.pipe(typeof Duration.toMillis);',
    'job.pipe([Duration.toMillis]);',
    'job.pipe(() => Duration.toMillis);',
    "job['pipe'](Duration.toMillis);",
    '(job.pipe as Pipe)(Duration.toMillis);',
  ];
  for (const use of uses) {
    const member = use.includes('Duration?.') ? 'Duration?.toMillis' : 'Duration.toMillis';
    expect(placesOf(`${DURATION} ${use}`, CALLABLE), use).toStrictEqual([`${CALLABLE} ${member}`]);
  }
});

it('[BMU-3760-16] a pipe on an Effect call with no recognised argument is reported at the member', () => {
  const code = `${BOTH} Effect.succeed(1).pipe(Duration.toMillis);`;
  expect(placesOf(code, 'migrate-pipe/')).toStrictEqual([]);
  expect(placesOf(code, CALLABLE)).toStrictEqual([ON_DURATION]);
});

it('[BMU-3760-17] [regression] a recognised pipe with a spread keeps its one manualPipeShape', () => {
  const pipe = 'Effect.succeed(1).pipe(...steps, Duration.toMillis)';
  const code = `${BOTH} ${pipe};`;
  expect(placesOf(code, 'migrate-pipe/')).toStrictEqual([`migrate-pipe/manualPipeShape ${pipe}`]);
  expect(placesOf(code, FALLBACK)).toStrictEqual([]);
  expect(placesOf(code, CALLABLE)).toStrictEqual([]);
});

const YIELDED = `${BOTH} export const u = Effect.gen(function* () { return yield* job.pipe(Duration.toMillis); });`;

it('[BMU-3760-18] [regression] a method pipe under yield* keeps the report of migrate-gen', () => {
  const ids = idsOf(YIELDED).filter((id) => id.startsWith('migrate-gen/'));
  expect(ids).toStrictEqual(['migrate-gen/fallbackYield']);
});

it('[BMU-3760-19] a method pipe argument under yield* gets one fallbackBareMember', () => {
  expect(placesOf(YIELDED, CALLABLE)).toStrictEqual([ON_DURATION]);
});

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
  'Random.nextBetween',
  'Random.nextIntBetween',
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
      {
        name: '[BMU-3760-5] [regression] a method pipe with a member of an own module',
        code: "import { Duration } from './own.ts'; job.pipe(Duration.toMillis);",
      },
      {
        name: '[BMU-3760-20] [regression] a type argument of a method pipe',
        code: `${DURATION} job.pipe<typeof Duration.toMillis>(own);`,
      },
      {
        name: '[BMU-3760-21] [regression] a method pipe in a string and in a comment',
        code: `${DURATION} Duration.toMillis(own); /* job.pipe(Duration.toMillis) */ export const text = 'job.pipe(Duration.toMillis)';`,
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
      {
        name: '[BMU-3760-6] method pipe argument',
        code: `${DURATION} job.pipe(Duration.toMillis);`,
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-3760-7] optional method pipe argument',
        code: `${DURATION} job?.pipe(Duration.toMillis);`,
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-3760-8] method pipe argument after a spread',
        code: `${DURATION} job.pipe(...steps, Duration.toMillis);`,
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-3760-22] renamed import as a method pipe argument',
        code: "import { Duration as Span } from 'effect'; job.pipe(Span.toMillis);",
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-3760-23] namespace import as a method pipe argument',
        code: "import * as Duration from 'effect/Duration'; job.pipe(Duration.toMillis);",
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-3760-24] namespace of the root as a method pipe argument',
        code: "import * as Fx from 'effect'; job.pipe(Fx.Duration.toMillis);",
        errors: callable,
        output: null,
      },
      {
        name: '[BMU-3760-25] two arguments of one method pipe',
        code: `${DURATION} job.pipe(Duration.toMillis, Duration.toMillis);`,
        errors: [report('fallbackBareMember'), report('fallbackBareMember')],
        output: null,
      },
      {
        name: '[BMU-3760-26] method pipe argument between comments',
        code: `${DURATION} job.pipe(/* first */ Duration.toMillis /* last */);`,
        errors: callable,
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
