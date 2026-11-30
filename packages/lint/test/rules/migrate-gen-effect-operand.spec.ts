/*
Feature: a generator whose `yield*` operand is still an Effect combinator declares the errors and deps of the op
  inside it (T-1370)
  Source: ai-plans/bdd/lint/migrate-gen-effect-operand-spec.feature.md (router run 5, handler.ts:84 and :129). The
  codemod converts a generator in the same pass in which other rules still rewrite its operands, so the op spec entry
  of an Effect-form operand is the entry its core form gets from `callSpecOf`.

  Scenario (valid): `Effect.forEach(xs, (x) => deliver(x), { concurrency: 'unbounded' })` gives the errors and deps of
    the op type of every member, the same as `all(xs.map((x) => deliver(x)), ...)`; a path callback
    (`Effect.forEach(xs, deliver)`) gives the same entries.
  Scenario (valid): `Effect.catchTags(fanOut(e), handlers)` and `Effect.catchTag(fanOut(e), 'Boom', handler)` give the
    deps of `fanOut` and no errors entry.
  Scenario (invalid): a block-bodied callback has no readable op type: no entry, the call text stays.
  Scenario (invalid): a callback returning an Effect call has no entry and the spec names no `typeof Effect.succeed`.
  Scenario (exceptional): `Effect.catchTags(Effect.forEach(xs, (x) => deliver(x)), handlers)` reads the inner forEach.
  Scenario (exceptional): `Effect.forEach(...items)` (a spread argument list) has no entry.

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = "import { Effect } from 'effect';";
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const opOf = (name: string): string => `Op<unknown, ErrorOf<${q(name)}>, Deps<${q(name)}>>`;
const mappedSpec = `<{ errors: ErrorOf<${opOf('deliver')}>; deps: Deps<${opOf('deliver')}> }>`;

/** One generator returning `yield* <operand>`, rewritten to `op<spec>('<name>')` returning `await use(<operand>)`. */
function genCase(title: string, name: string, operand: string, spec: string): InvalidCase {
  return {
    name: `[migrate-gen] ${title}`,
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      `const ${name} = Effect.gen(function* () {`,
      `  return yield* ${operand};`,
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      `const ${name} = op${spec}('${name}')(async ({ use }) => {`,
      `  return await use(${operand});`,
      '});',
    ),
  };
}

const invalid: InvalidCase[] = [
  genCase(
    'Effect.forEach with an arrow callback states the op type of the mapped call',
    'a',
    "Effect.forEach(xs, (x) => deliver(x), { concurrency: 'unbounded' })",
    mappedSpec,
  ),
  genCase(
    'Effect.forEach with a path callback states the op type of its calls',
    'b',
    'Effect.forEach(xs, deliver)',
    mappedSpec,
  ),
  genCase(
    'Effect.catchTags states the deps of its operand and no errors',
    'c',
    'Effect.catchTags(fanOut(e), { Boom: () => Effect.succeed(1) })',
    `<{ deps: Deps<${q('fanOut')}> }>`,
  ),
  genCase(
    'Effect.catchTag states the deps of its operand and no errors',
    'd',
    "Effect.catchTag(fanOut(e), 'Boom', () => Effect.succeed(1))",
    `<{ deps: Deps<${q('fanOut')}> }>`,
  ),
  genCase(
    'a block-bodied callback has no readable op type (invalid)',
    'e',
    'Effect.forEach(xs, (x) => { return deliver(x); })',
    '',
  ),
  genCase(
    'a callback returning an Effect call has no entry (invalid)',
    'f',
    'Effect.forEach(xs, (x) => Effect.succeed(x))',
    '',
  ),
  genCase(
    'catchTags over a forEach reads the inner forEach (exceptional)',
    'g',
    'Effect.catchTags(Effect.forEach(xs, (x) => deliver(x)), handlers)',
    `<{ deps: Deps<${opOf('deliver')}> }>`,
  ),
  genCase('a spread argument list has no entry (exceptional)', 'h', 'Effect.forEach(...items)', ''),
];

runRuleCases(
  'migrate-gen-effect-operand',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
