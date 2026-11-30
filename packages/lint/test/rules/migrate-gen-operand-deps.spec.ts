/*
Feature: a generator rewritten to `use(...)` of a core combinator call declares the deps of its operands (T-1362)
  Source: ai-plans/bdd/lint/migrate-gen-op-spec-operand-deps.feature.md. When `yield*` reads a call of a core
  combinator, the spec entry is built from the query of its operand op (the `queryOf` of the combinator rules),
  not from `ReturnType<typeof combinator>`, which erases the type arguments of a generic function.

  Scenario (valid): `all(xs.map((x) => f(x)), options)` gives the op type of `f` (errors and deps of every member);
    `recover(op, handlers)` gives the deps of `op` and no errors entry; `all([a, b])` keeps its exact op type.
  Scenario (invalid): `all(ops)` of unknown origin has no readable operand: no entry for it, the call text stays.
  Scenario (exceptional): an own function `all` keeps `ReturnType<typeof all>`.

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Effect } from 'effect';",
  "import { all, recover } from '@better-effect/core';",
);
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const opOf = (name: string): string => `Op<unknown, ErrorOf<${q(name)}>, Deps<${q(name)}>>`;

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen] all over a mapped array states the op type of the mapped call',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'const a = Effect.gen(function* () {',
      "  return yield* all(xs.map((x) => deliver(x)), { concurrency: 'unbounded' });",
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      `const a = op<{ errors: ErrorOf<${opOf('deliver')}>; deps: Deps<${opOf('deliver')}> }>('a')(async ({ use }) => {`,
      "  return await use(all(xs.map((x) => deliver(x)), { concurrency: 'unbounded' }));",
      '});',
    ),
  },
  {
    name: '[migrate-gen] recover states the deps of its operand and no errors',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'const b = Effect.gen(function* () {',
      '  return yield* recover(fanOut(e), handlers);',
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      `const b = op<{ deps: Deps<${q('fanOut')}> }>('b')(async ({ use }) => {`,
      '  return await use(recover(fanOut(e), handlers));',
      '});',
    ),
  },
  {
    name: '[migrate-gen] all over a literal keeps its exact op type',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'const c = Effect.gen(function* () {',
      '  return yield* all([f(1), g(2)]);',
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      `const c = op<{ errors: ErrorOf<Op<unknown, ErrorOf<${q('f')}> | ErrorOf<${q('g')}>, Deps<${q('f')}> & Deps<${q('g')}>>>; deps: Deps<Op<unknown, ErrorOf<${q('f')}> | ErrorOf<${q('g')}>, Deps<${q('f')}> & Deps<${q('g')}>>> }>('c')(async ({ use }) => {`,
      '  return await use(all([f(1), g(2)]));',
      '});',
    ),
  },
  {
    name: '[migrate-gen] all over an array of unknown origin has no readable operand',
    filename: 'src/sample.ts',
    code: lines(HEADER, 'const d = Effect.gen(function* () {', '  return yield* all(ops);', '});'),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      "const d = op('d')(async ({ use }) => {",
      '  return await use(all(ops));',
      '});',
    ),
  },
  {
    name: '[migrate-gen] an own function named all is an ordinary call',
    filename: 'src/sample.ts',
    code: lines(
      "import { Effect } from 'effect';",
      'const all = (n: number) => load(n);',
      'const e = Effect.gen(function* () {',
      '  return yield* all(1);',
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      "import { Effect } from 'effect';",
      'const all = (n: number) => load(n);',
      `const e = op<{ errors: ErrorOf<${q('all')}>; deps: Deps<${q('all')}> }>('e')(async ({ use }) => {`,
      '  return await use(all(1));',
      '});',
    ),
  },
];

runRuleCases(
  'migrate-gen-operand-deps',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
