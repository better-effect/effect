import { expect, it } from '@rstest/core';
import type { Linter } from 'eslint';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { FALLBACK, CALLABLE, messagesOf, idOf, idsOf } from '../support/bare-member-messages.ts';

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
