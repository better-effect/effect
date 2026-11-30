/*
Feature: a `recover` / catchTags operand declares the errors and deps of its inline-arrow handlers (T-1389)
  Source: ai-plans/bdd/lint/migrate-gen-inline-recover-handlers.feature.md (follow-up of T-1383). An inline arrow has
  no name to put in a `typeof`, but its expression body is what it returns: when every name the query of that body
  reads with `typeof` is a top-level declaration or import of the module, the query is in scope at the op spec and
  stands for the handler, exactly as `ReturnType<typeof onBoom>` stands for a named handler. A name bound by the
  arrow's parameters or declared inside the generator is out of scope there, so such a handler keeps the fallback.

  Scenario (valid): `recover(fanOut(e), { Boom: (b) => onBoom(b), Missing: () => lookup('k') })` gives
    `errors: Exclude<ErrorOf<ReturnType<typeof fanOut>>, { readonly name: 'Boom' | 'Missing' }> |
    ErrorOf<ReturnType<typeof onBoom>> | ErrorOf<ReturnType<typeof lookup>>` and `deps: Deps<ReturnType<typeof
    fanOut>> & ReturnedDeps<ReturnType<typeof onBoom>> & ReturnedDeps<ReturnType<typeof lookup>>`.
  Scenario (valid): `Effect.catchTags(fanOut(e), { Boom: (b) => onBoom(b) })` and
    `Effect.catchTag(fanOut(e), 'Boom', (b) => onBoom(b))` give the same entries for the one handler.
  Scenario (valid): a named handler next to an inline arrow over an imported object's member
    (`{ Boom: onBoom, Missing: () => store.lookup('k') }`) reads both.
  Scenario (valid): an arrow whose body is a core combinator (`() => settle(lookup('k'))`) is read as the op type of
    that combinator.
  Scenario (valid): an arrow calling a function the module declares at its top (`const retry = ...`) is read.
  Scenario (invalid): an arrow calling a member of its own parameter (`(b) => b.retry()`) keeps the operand deps only.
  Scenario (invalid): an arrow parameter that shadows an imported name (`(lookup) => lookup('k')`) keeps the operand
    deps only.
  Scenario (invalid): an arrow calling a local of the generator body keeps the operand deps only, and no spec entry
    names that local.
  Scenario (invalid): an imported name shadowed by a local of a block around the recover keeps the operand deps only.
  Scenario (invalid): a block-bodied arrow, an async arrow and an arrow calling a name the module neither declares nor
    imports each keep the operand deps only.
  Scenario (exceptional): an arrow returning an `effect` member call (`() => Effect.succeed(1)`) is not read.
  Scenario (exceptional): `settle(recover(fanOut(e), { Missing: () => lookup('k') }))` reads the recover as an op type
    inside the settle.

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
  "import { fanOut, lookup, onBoom, store } from './deps';",
);
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const FAN = q('fanOut');
const operandOnly = `<{ deps: Deps<${FAN}> }>`;

interface Parts {
  readonly errors: string;
  readonly deps: string;
}

/** Errors and deps texts of a recover of `fanOut(e)` by handlers with the given queries, keyed by the recovered tags. */
function recovered(tags: string, queries: readonly string[]): Parts {
  return {
    errors: [
      `Exclude<ErrorOf<${FAN}>, { readonly name: ${tags} }>`,
      ...queries.map((query) => `ErrorOf<${query}>`),
    ].join(' | '),
    deps: [`Deps<${FAN}>`, ...queries.map((query) => `ReturnedDeps<${query}>`)].join(' & '),
  };
}

function specOf(parts: Parts): string {
  return `<{ errors: ${parts.errors}; deps: ${parts.deps} }>`;
}

/**
 * One generator `name` with the given body lines (the last one returns `yield* <operand>`), rewritten to `op<spec>`
 * with the migrated body lines; `prelude` lines sit between the imports and the generator.
 */
function siteCase(
  title: string,
  name: string,
  site: {
    readonly prelude?: readonly string[];
    readonly body: readonly string[];
    readonly migrated: readonly string[];
  },
  spec: string,
): InvalidCase {
  const prelude = site.prelude ?? [];
  return {
    name: `[migrate-gen] ${title}`,
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      ...prelude,
      `const ${name} = Effect.gen(function* () {`,
      ...site.body,
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      ...prelude,
      `const ${name} = op${spec}('${name}')(async ({ use }) => {`,
      ...site.migrated,
      '});',
    ),
  };
}

/** One generator returning `yield* <operand>`, rewritten to `op<spec>('<name>')` returning `await use(<operand>)`. */
function genCase(title: string, name: string, operand: string, spec: string): InvalidCase {
  return siteCase(
    title,
    name,
    { body: [`  return yield* ${operand};`], migrated: [`  return await use(${operand});`] },
    spec,
  );
}

const oneHandler = specOf(recovered("'Boom'", [q('onBoom')]));
const nested = recovered("'Missing'", [q('lookup')]);
const nestedOp = `Op<unknown, never, Deps<Op<unknown, ${nested.errors}, ${nested.deps}>>>`;

const invalid: InvalidCase[] = [
  genCase(
    'recover with two inline arrows over module names states the recovered errors and the handler entries',
    'alpha',
    "recover(fanOut(e), { Boom: (b) => onBoom(b), Missing: () => lookup('k') })",
    specOf(recovered("'Boom' | 'Missing'", [q('onBoom'), q('lookup')])),
  ),
  genCase(
    'Effect.catchTags with an inline arrow states the handler entries',
    'bravo',
    'Effect.catchTags(fanOut(e), { Boom: (b) => onBoom(b) })',
    oneHandler,
  ),
  genCase(
    'Effect.catchTag with an inline arrow states the handler entries',
    'charlie',
    "Effect.catchTag(fanOut(e), 'Boom', (b) => onBoom(b))",
    oneHandler,
  ),
  genCase(
    'a named handler next to an inline arrow over an imported member reads both',
    'delta',
    "recover(fanOut(e), { Boom: onBoom, Missing: () => store.lookup('k') })",
    specOf(recovered("'Boom' | 'Missing'", [q('onBoom'), q('store.lookup')])),
  ),
  genCase(
    'an inline arrow returning a core combinator is read as its op type',
    'foxtrot',
    "recover(fanOut(e), { Missing: () => settle(lookup('k')) })",
    specOf(recovered("'Missing'", [`Op<unknown, never, Deps<${q('lookup')}>>`])),
  ),
  siteCase(
    'an inline arrow calling a top-level function of the module is read',
    'golf',
    {
      prelude: ["const retry = () => lookup('k');"],
      body: ['  return yield* recover(fanOut(e), { Missing: () => retry() });'],
      migrated: ['  return await use(recover(fanOut(e), { Missing: () => retry() }));'],
    },
    specOf(recovered("'Missing'", [q('retry')])),
  ),
  genCase(
    'an inline arrow calling a member of its parameter keeps the operand deps only (invalid)',
    'hotel',
    'recover(fanOut(e), { Boom: (b) => b.retry() })',
    operandOnly,
  ),
  genCase(
    'an inline arrow parameter shadowing an import keeps the operand deps only (invalid)',
    'india',
    "recover(fanOut(e), { Missing: (lookup) => lookup('k') })",
    operandOnly,
  ),
  siteCase(
    'an inline arrow calling a local of the generator body keeps the operand deps only (invalid)',
    'juliet',
    {
      body: [
        "  const again = () => lookup('k');",
        '  return yield* recover(fanOut(e), { Missing: () => again() });',
      ],
      migrated: [
        "  const again = () => lookup('k');",
        '  return await use(recover(fanOut(e), { Missing: () => again() }));',
      ],
    },
    operandOnly,
  ),
  siteCase(
    'an import shadowed by a local of a block around the recover keeps the operand deps only (invalid)',
    'kilo',
    {
      body: [
        '  if (e) {',
        '    const lookup = make();',
        "    return yield* recover(fanOut(e), { Missing: () => lookup('k') });",
        '  }',
        '  return 0;',
      ],
      migrated: [
        '  if (e) {',
        '    const lookup = make();',
        "    return await use(recover(fanOut(e), { Missing: () => lookup('k') }));",
        '  }',
        '  return 0;',
      ],
    },
    operandOnly,
  ),
  genCase(
    'a block-bodied inline arrow keeps the operand deps only (invalid)',
    'lima',
    'recover(fanOut(e), { Boom: (b) => { return onBoom(b); } })',
    operandOnly,
  ),
  genCase(
    'an async inline arrow keeps the operand deps only (invalid)',
    'mike',
    'recover(fanOut(e), { Boom: async (b) => onBoom(b) })',
    operandOnly,
  ),
  genCase(
    'an inline arrow calling a name the module neither declares nor imports keeps the operand deps only (invalid)',
    'november',
    'recover(fanOut(e), { Boom: () => undeclared() })',
    operandOnly,
  ),
  genCase(
    'an inline arrow returning an effect member call is not read (exceptional)',
    'oscar',
    'Effect.catchTags(fanOut(e), { Boom: () => Effect.succeed(1) })',
    operandOnly,
  ),
  genCase(
    'a recover by an inline arrow inside settle is read as an op type (exceptional)',
    'papa',
    "settle(recover(fanOut(e), { Missing: () => lookup('k') }))",
    `<{ errors: ErrorOf<${nestedOp}>; deps: Deps<${nestedOp}> }>`,
  ),
];

runRuleCases(
  'migrate-gen-inline-recover-handlers',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
