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
