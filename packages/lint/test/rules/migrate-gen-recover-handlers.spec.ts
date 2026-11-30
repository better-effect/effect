/*
Feature: a `recover` / catchTags operand declares the errors and deps of its named handlers (T-1383)
  Source: ai-plans/bdd/lint/migrate-gen-recover-handler-spec.feature.md (follow-up of T-1362 and T-1370). The op spec
  entry of `recover(op, handlers)`, `Effect.catchTags(op, handlers)` and `Effect.catchTag(op, 'Tag', handler)` is what
  core's `Recovered` type gives: the operand's errors minus the recovered tags plus each handler's errors, and the
  operand's deps plus each handler's deps, each handler read as `ReturnType<typeof handler>`.

  Scenario (valid): `recover(fanOut(e), { Boom: onBoom, Missing: onMissing })` gives
    `errors: Exclude<ErrorOf<ReturnType<typeof fanOut>>, { readonly name: 'Boom' | 'Missing' }> |
    ErrorOf<ReturnType<typeof onBoom>> | ErrorOf<ReturnType<typeof onMissing>>` and `deps: Deps<ReturnType<typeof
    fanOut>> & ReturnedDeps<ReturnType<typeof onBoom>> & ReturnedDeps<ReturnType<typeof onMissing>>`.
  Scenario (valid): `Effect.catchTags(fanOut(e), { Boom: onBoom })` and `Effect.catchTag(fanOut(e), 'Boom', onBoom)`
    give the same entries for the one handler.
  Scenario (valid): a member-path handler under a string-literal key (`{ 'Boom': handlers.boom }`) is read as
    `ReturnType<typeof handlers.boom>`.
  Scenario (invalid): an inline arrow next to a named handler gives the deps of the operand and no errors entry.
  Scenario (invalid): a computed key, a spread entry, a method, an empty handler object and a non-literal `catchTag`
    tag each give the deps of the operand and no errors entry.
  Scenario (exceptional): an operand without a query (`recover(make()(), { Boom: onBoom })`) gives no entry.
  Scenario (exceptional): a handler that is an `effect` member (`{ Boom: Effect.succeed }`) is not read.
  Scenario (exceptional): `settle(recover(fanOut(e), { Boom: onBoom }))` reads the recover as an op type inside the
    settle.

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Effect } from 'effect';",
  "import { recover, settle } from '@better-effect/core';",
);
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const FAN = q('fanOut');
const operandOnly = `<{ deps: Deps<${FAN}> }>`;

/** Errors and deps texts of a recover of `fanOut(e)` by the named handlers, keyed by the recovered tags. */
function recovered(
  tags: string,
  handlers: readonly string[],
): { readonly errors: string; readonly deps: string } {
  return {
    errors: [
      `Exclude<ErrorOf<${FAN}>, { readonly name: ${tags} }>`,
      ...handlers.map((handler) => `ErrorOf<${q(handler)}>`),
    ].join(' | '),
    deps: [`Deps<${FAN}>`, ...handlers.map((handler) => `ReturnedDeps<${q(handler)}>`)].join(' & '),
  };
}

function specOf(parts: { readonly errors: string; readonly deps: string }): string {
  return `<{ errors: ${parts.errors}; deps: ${parts.deps} }>`;
}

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

const oneHandler = specOf(recovered("'Boom'", ['onBoom']));
const nested = recovered("'Boom'", ['onBoom']);
const nestedOp = `Op<unknown, never, Deps<Op<unknown, ${nested.errors}, ${nested.deps}>>>`;

const invalid: InvalidCase[] = [
  genCase(
    'recover with two named handlers states the recovered errors and the handler entries',
    'a',
    'recover(fanOut(e), { Boom: onBoom, Missing: onMissing })',
    specOf(recovered("'Boom' | 'Missing'", ['onBoom', 'onMissing'])),
  ),
  genCase(
    'Effect.catchTags with a named handler states the handler entries',
    'b',
    'Effect.catchTags(fanOut(e), { Boom: onBoom })',
    oneHandler,
  ),
  genCase(
    'Effect.catchTag with a named handler states the handler entries',
    'c',
    "Effect.catchTag(fanOut(e), 'Boom', onBoom)",
    oneHandler,
  ),
  genCase(
    'a member-path handler under a string-literal key is read through its path',
    'd',
    "recover(fanOut(e), { 'Boom': handlers.boom })",
    specOf(recovered("'Boom'", ['handlers.boom'])),
  ),
  genCase(
    'an inline arrow next to a named handler keeps the operand deps only (invalid)',
    'f',
    'recover(fanOut(e), { Boom: onBoom, Missing: () => 0 })',
    operandOnly,
  ),
  genCase(
    'a computed key keeps the operand deps only (invalid)',
    'g',
    'recover(fanOut(e), { [tag]: onBoom })',
    operandOnly,
  ),
  genCase(
    'a spread entry keeps the operand deps only (invalid)',
    'h',
    'recover(fanOut(e), { Boom: onBoom, ...rest })',
    operandOnly,
  ),
  genCase(
    'a method handler keeps the operand deps only (invalid)',
    'i',
    'recover(fanOut(e), { Boom(x) { return x; } })',
    operandOnly,
  ),
  genCase(
    'an empty handler object keeps the operand deps only (invalid)',
    'j',
    'recover(fanOut(e), {})',
    operandOnly,
  ),
  genCase(
    'a non-literal catchTag tag keeps the operand deps only (invalid)',
    'k',
    'Effect.catchTag(fanOut(e), TAG, onBoom)',
    operandOnly,
  ),
  genCase(
    'an operand without a query gives no entry (exceptional)',
    'l',
    'recover(make()(), { Boom: onBoom })',
    '',
  ),
  genCase(
    'an effect member as a handler is not read (exceptional)',
    'm',
    'Effect.catchTags(fanOut(e), { Boom: Effect.succeed })',
    operandOnly,
  ),
  genCase(
    'a recover inside settle is read as an op type (exceptional)',
    'n',
    'settle(recover(fanOut(e), { Boom: onBoom }))',
    `<{ errors: ErrorOf<${nestedOp}>; deps: Deps<${nestedOp}> }>`,
  ),
];

runRuleCases(
  'migrate-gen-recover-handlers',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
