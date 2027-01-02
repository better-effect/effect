import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';

const HEAD = "import { Schema } from 'effect';";
const ASYNC_OR_GENERATOR = 'fallbackFilterAsyncOrGenerator';
const THROWS = 'fallbackFilterThrows';

const lines = (...rows: string[]): string => rows.join('\n');
const withHead = (...rows: string[]): string => lines(HEAD, ...rows);
const filter = (argument: string): string =>
  withHead(`const check = Schema.makeFilter<string>(${argument});`);

const kept = (name: string, code: string, ...messageIds: string[]): InvalidCase => ({
  name,
  code,
  errors: messageIds.map((messageId) => report(messageId)),
  output: null,
});

const valid: ValidCase[] = [
  {
    name: '[migrate-schema] [FG-27] [regression] the same name from another module is not reported',
    code: lines(
      "import { Schema } from './schema.ts';",
      'const check = Schema.makeFilter(async () => true);',
    ),
  },
  {
    name: '[migrate-schema] [FG-28] [regression] a local name that hides Schema is not reported',
    code: withHead(
      'const byParameter = (Schema: Local) => Schema.makeFilter(async () => true);',
      'function byConst() { const Schema = local; return Schema.makeFilter(async () => true); }',
      'function byVar() { if (ready) { var Schema = local; } return Schema.makeFilter(async () => true); }',
      'function byEnum() { enum Schema { makeFilter } return Schema.makeFilter(async () => true); }',
      'namespace Outer { namespace Schema { export const makeFilter = local; } Schema.makeFilter(async () => true); }',
    ),
  },
];

const invalid: InvalidCase[] = [
  kept(
    '[migrate-schema] [FG-15] an async filter in parentheses is left in place',
    filter('(async (value) => value.length > 0)'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-16] an async filter behind as is left in place',
    filter('(async (value) => value.length > 0) as never'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-17] an async filter behind satisfies is left in place',
    filter('(async (value) => value.length > 0) satisfies unknown'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-18] an async filter behind a non-null assertion is left in place',
    filter('(async (value) => value.length > 0)!'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-19] an async filter behind an angle bracket assertion is left in place',
    filter('<never>(async (value) => value.length > 0)'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-20] a generator filter behind as is left in place',
    filter('(function* (value) { return true; }) as never'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-21] an async filter behind two assertions is left in place',
    filter('(async (value) => true) as unknown as never'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-22] [regression] a synchronous filter behind as keeps its message',
    filter('((value) => isEmail(value)) as never'),
    THROWS,
  ),
  kept(
    '[migrate-schema] [FG-23] [regression] a named filter behind as keeps its message',
    filter('isEmail as never'),
    THROWS,
  ),
  kept(
    '[migrate-schema] [FG-24] an async filter of a renamed import is left in place',
    lines(
      "import { Schema as S } from 'effect';",
      'const check = S.makeFilter<string>(async (value) => value.length > 0);',
    ),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-25] an async filter of a subpath namespace import is left in place',
    lines(
      "import * as Schema from 'effect/Schema';",
      'const check = Schema.makeFilter<string>(async (value) => value.length > 0);',
    ),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-26] an async filter of a root namespace import is left in place',
    lines(
      "import * as Effect from 'effect';",
      'const check = Effect.Schema.makeFilter<string>(async (value) => value.length > 0);',
    ),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-29] two filters in one statement are each reported',
    withHead(
      'const checks = [Schema.makeFilter<string>(async (value) => value.length > 0), Schema.makeFilter<string>(function* (value) { return value.length > 0; })];',
    ),
    ASYNC_OR_GENERATOR,
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-30] an async filter inside a synchronous filter gets its own message',
    filter('(value) => describe(Schema.makeFilter<string>(async (inner) => inner === value))'),
    THROWS,
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-31] an async filter deep in an object is left in place',
    withHead(
      'const make = () => ({ rules: { check: Schema.makeFilter<string>(async (value) => value.length > 0) } });',
    ),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-32] [regression] an async filter inside a Model.Class gives only the class message',
    withHead(
      "import { Model } from 'effect/unstable/schema';",
      "class User extends Model.Class<User>('User')({ name: Schema.makeFilter<string>(async (value) => value.length > 0) }) {}",
    ),
    'fallbackModelClass',
  ),
  kept(
    '[migrate-schema] [FG-33] an async filter behind an optional chain is left in place',
    withHead('const check = Schema?.makeFilter<string>(async (value) => value.length > 0);'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-34] an async filter with an instantiation expression is left in place',
    withHead(
      'const check = Schema.makeFilter((async <T>(value: T) => value !== undefined)<string>);',
    ),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-35] [regression] an async filter named by a const keeps its message',
    withHead(
      'const isFilled = async (value: string) => value.length > 0;',
      'const check = Schema.makeFilter<string>(isFilled);',
    ),
    THROWS,
  ),
  kept(
    '[migrate-schema] [FG-36] an async filter after void is left in place',
    withHead('void Schema.makeFilter<string>(async (value) => value.length > 0);'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-37] [regression] the word async in a comment and a string keeps the message',
    filter("/* async */ (value) => describe('async function* () {}', value)"),
    THROWS,
  ),
  kept(
    '[migrate-schema] [FG-38] an async function with comments between its words is left in place',
    filter('async/* a */function/* b */(value) { return value.length > 0; }'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-39] only the Effect filter of a half converted file is reported',
    withHead(
      "import * as z from 'zod/mini';",
      'const done = z.refine<string>(async (value) => value.length > 0);',
      'const check = Schema.makeFilter<string>(async (value) => value.length > 0);',
    ),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-40] [regression] a spread argument keeps its message',
    filter('...checks'),
    THROWS,
  ),
  kept(
    '[migrate-schema] [FG-41] an async filter with an empty body is left in place',
    filter('async () => {}'),
    ASYNC_OR_GENERATOR,
  ),
  kept(
    '[migrate-schema] [FG-42] [regression] a conditional between two filters keeps its message',
    filter('strict ? async (value) => value.length > 0 : isEmail'),
    THROWS,
  ),
];

runRuleCases(
  'migrate-schema-filter-shapes',
  migrateSchemaRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
