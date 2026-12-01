/*
Feature: the op spec of a converted resource states the exact errors and deps of generic core combinators (T-1340)
  Source: ai-plans/bdd/lint/migrate-query-generic-combinators.feature.md. The query of a call is an op type built from
  the query of its inner op(s): `settle` has no failures; `timeout` adds `TimeoutLimitError`; `provide` drops the provided keys
  from the deps; `all`/`race`/`any` over a literal union the failures and intersect the deps; `map`/`tap`/`shield`
  keep the query of their op (nested too). Shapes the syntax cannot express fall back and keep their text. A callee is
  a core combinator when it is bound to an import of `@better-effect/core` (alias or namespace member); a name bound
  to anything else is an ordinary call; an unbound name keeps the by-name reading.

  Scenario (valid): `ensuring(settle(x), cleanup)`, `timeout(x, 100)`, `provide(x, { a: 1 })`, `provide(x, extra)`,
    `all([a, b])`, `all({ k: a })`, `race([a, b])`, `any([a, b])`, nested `map(timeout(x, 5), f)`, an aliased and a
    namespace import of the combinator each get the exact spec.
  Scenario (invalid): `recover(x, handlers)`, `timeout(x, 5, options)`, `provide(x, { ...rest })`,
    `provide(x, { [k]: 1 })`, `all(ops)`, `all([])`, `race([...xs])`: `fallbackResourceShape`, text unchanged.
  Scenario (exceptional): `settle()` and `all([() => 1])`: `fallbackResourceShape`; a user function named `map`
    (own declaration or import from another module) gets `ReturnType<typeof map>`.

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const EFFECT = "import { Effect } from 'effect';";

/** An op type with the given errors and deps, the way the query of a combinator call spells it. */
const opOf = (errors: string, deps: string): string => `Op<unknown, ${errors}, ${deps}>`;

/** `Effect.ensuring(<expr>, cleanup)` under the given import lines. */
function source(expr: string, imports: readonly string[] = [EFFECT]): string {
  return lines(...imports, `Effect.ensuring(${expr}, cleanup);`);
}

/** The block the rule writes for `source(expr, imports)` when the operand has the op type `query`. */
function converted(expr: string, query: string, imports: readonly string[] = [EFFECT]): string {
  return lines(
    ...imports,
    `op<{ errors: ErrorOf<${query}>; deps: Deps<${query}> & Deps<typeof cleanup> }>('sample_L${String(imports.length + 1)}')(async ({ use }) => {`,
    `  try { return await use(${expr}); } finally { await use(shield(cleanup)); }`,
    '});',
  );
}

function rewrite(
  name: string,
  expr: string,
  query: string,
  imports: readonly string[] = [EFFECT],
): InvalidCase {
  return {
    name: `[migrate-resources] ${name}`,
    filename: 'src/sample.ts',
    code: source(expr, imports),
    errors: [report('autoEnsuring')],
    output: converted(expr, query, imports),
  };
}

function unchanged(name: string, expr: string, imports: readonly string[] = [EFFECT]): InvalidCase {
  return {
    name: `[migrate-resources] ${name} keeps its text`,
    filename: 'src/sample.ts',
    code: source(expr, imports),
    errors: [report('fallbackResourceShape')],
    output: null,
  };
}

const CORE = "import { map as m, settle } from '@better-effect/core';";
const NAMESPACE = "import * as core from '@better-effect/core';";
const OWN_MAP = "import { map } from './util.ts';";

const invalid: InvalidCase[] = [
  rewrite(
    'settle has no failures and the deps of its op',
    'settle(x)',
    opOf('never', 'Deps<typeof x>'),
  ),
  rewrite(
    'timeout adds TimeoutLimitError to the failures of its op',
    'timeout(inner(1), 100)',
    opOf('ErrorOf<ReturnType<typeof inner>> | TimeoutLimitError', 'Deps<ReturnType<typeof inner>>'),
  ),
  rewrite(
    'provide with an object literal drops the literal keys from the deps',
    'provide(x, { a: 1, b: 2 })',
    opOf('ErrorOf<typeof x>', "Omit<Deps<typeof x>, 'a' | 'b'>"),
  ),
  rewrite(
    'provide with a name drops keyof typeof that name from the deps',
    'provide(x, extra)',
    opOf('ErrorOf<typeof x>', 'Omit<Deps<typeof x>, keyof typeof extra>'),
  ),
  rewrite(
    'all over an array literal unions the failures and intersects the deps',
    'all([a, b(1)])',
    opOf(
      'ErrorOf<typeof a> | ErrorOf<ReturnType<typeof b>>',
      'Deps<typeof a> & Deps<ReturnType<typeof b>>',
    ),
  ),
  rewrite(
    'all over an object literal reads the member values',
    'all({ k: a, l: b })',
    opOf('ErrorOf<typeof a> | ErrorOf<typeof b>', 'Deps<typeof a> & Deps<typeof b>'),
  ),
  rewrite(
    'race over an array literal unions the failures',
    'race([a, b])',
    opOf('ErrorOf<typeof a> | ErrorOf<typeof b>', 'Deps<typeof a> & Deps<typeof b>'),
  ),
  rewrite(
    'any over an array literal unions the failures',
    'any([a, b])',
    opOf('ErrorOf<typeof a> | ErrorOf<typeof b>', 'Deps<typeof a> & Deps<typeof b>'),
  ),
  rewrite(
    'map over timeout recurses into the synthesized op type',
    'map(timeout(x, 5), f)',
    opOf('ErrorOf<typeof x> | TimeoutLimitError', 'Deps<typeof x>'),
  ),
  rewrite(
    'settle over a timeout of a call nests the op types',
    'settle(timeout(inner(1), 5))',
    opOf(
      'never',
      `Deps<${opOf('ErrorOf<ReturnType<typeof inner>> | TimeoutLimitError', 'Deps<ReturnType<typeof inner>>')}>`,
    ),
  ),
  rewrite('an aliased core import is a core combinator', 'm(x, f)', 'typeof x', [CORE, EFFECT]),
  rewrite(
    'a core import of settle is a core combinator next to an alias',
    'settle(x)',
    opOf('never', 'Deps<typeof x>'),
    [CORE, EFFECT],
  ),
  rewrite(
    'a member of a core namespace import is a core combinator',
    'core.settle(x)',
    opOf('never', 'Deps<typeof x>'),
    [NAMESPACE, EFFECT],
  ),
  rewrite(
    'a user map imported from another module is an ordinary call',
    'map(x, f)',
    'ReturnType<typeof map>',
    [OWN_MAP, EFFECT],
  ),
  {
    name: '[migrate-resources] a user map declared in the file is an ordinary call',
    filename: 'src/sample.ts',
    code: lines(
      EFFECT,
      'function map(a: number, b: number) { return a + b; }',
      'Effect.ensuring(map(1, 2), cleanup);',
    ),
    errors: [report('autoEnsuring')],
    output: lines(
      EFFECT,
      'function map(a: number, b: number) { return a + b; }',
      "op<{ errors: ErrorOf<ReturnType<typeof map>>; deps: Deps<ReturnType<typeof map>> & Deps<typeof cleanup> }>('sample_L3')(async ({ use }) => {",
      '  try { return await use(map(1, 2)); } finally { await use(shield(cleanup)); }',
      '});',
    ),
  },
  unchanged('recover changes the failures by its handlers', 'recover(x, handlers)'),
  unchanged('timeout with options has a fallback handler', 'timeout(x, 5, { onTimeout: f })'),
  unchanged('provide with a spread key', 'provide(x, { ...rest })'),
  unchanged('provide with a computed key', 'provide(x, { [k]: 1 })'),
  unchanged('all over a name', 'all(ops)'),
  unchanged('all over an empty literal', 'all([])'),
  unchanged('race over a spread member', 'race([...xs])'),
  unchanged('settle without an argument', 'settle()'),
  unchanged('all over an arrow member', 'all([() => 1])'),
  unchanged('settle over a non-op argument', 'settle(() => 1)'),
];

runRuleCases(
  'migrate-resources generic combinator queries',
  migrateResourcesRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
