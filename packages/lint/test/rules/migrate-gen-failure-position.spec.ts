/*
Feature: a failure `yield*` that ends a statement becomes `return fail(...)` for the whole statement (T-1378)
  Source: ai-plans/bdd/lint/migrate-gen-failure-position.feature.md (T-1251 finding: `const e = yield* new X()` became
  `const e = fail(new X())`). A failure operand is `new X(...)` or `Effect.fail(new X(...))`; the generator never
  resumes after it. When it ends a statement (an expression statement with or without parentheses, a `return`, the
  only declarator of a declaration directly in a block or a switch case whose names are never read, a plain `=` to a
  name or a pattern), the whole statement becomes `return fail(...)` (sync-proven: `throw ...`) and keeps its own
  semicolon. Any other declarator or assignment of a failure reports `fallbackYield`.

  Scenario (valid): `if (!ok) { const e = yield* new Boom(); }` with `e` never read becomes
    `if (!ok) { return fail(new Boom()); }`; the same for `yield* Effect.fail(new Boom())` and for a destructured
    `const { a } = ...`.
  Scenario (valid): `let e;` then `e = yield* new Boom();` becomes `return fail(new Boom());`; the same for
    `Effect.fail`.
  Scenario (valid): `yield* Effect.fail(new Boom());` and `if (a) yield* Effect.fail(new Boom());` become
    `return fail(new Boom());` and `if (a) return fail(new Boom());`, like `yield* new Boom();`.
  Scenario (valid): a declarator in a switch case becomes `case 1: return fail(new Boom());`.
  Scenario (valid): `return yield* new Boom();`, `return yield* Effect.fail(new Boom());` and `yield* new Boom()`
    without a semicolon keep their current `return fail(new Boom())` form.
  Scenario (invalid): `const e = yield* new Boom(); return e;` (the binding is read) reports `fallbackYield` and changes
    nothing; the same for `Effect.fail` and for a `var` read by a function declaration.
  Scenario (invalid): `const e = yield* new Boom(), f = 2;`, `for (const e = yield* new Boom(); ;) {}`,
    `obj.e = yield* new Boom();` and `e = f = yield* new Boom();` report `fallbackYield` and change nothing.
  Scenario (exceptional): `(yield* new Boom());` and `((yield* Effect.fail(new Boom())));` become
    `return fail(new Boom());` (no `(return ...)`).
  Scenario (exceptional): `const e = yield* new Boom(yield* a);` becomes `return fail(new Boom(await use(a)));`;
    `const { a = yield* b } = yield* new Boom();` reports `fallbackYield`.
  Scenario (exceptional): in a sync-proven generator, `(yield* new Boom());`, `return (yield* new Boom());` and an
    unread `const e = yield* new Boom();` become `throw new Boom();`.

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const HEADER = "import { Effect } from 'effect';";
const lines = (...rows: string[]): string => rows.join('\n');
const gen = (...body: string[]): string =>
  lines(HEADER, 'const o = Effect.gen(function* () {', ...body.map((row) => `  ${row}`), '});');
const op = (spec: string, context: string, ...body: string[]): string =>
  lines(
    HEADER,
    `const o = op${spec}('o')(async (${context}) => {`,
    ...body.map((row) => `  ${row}`),
    '});',
  );
const BOOM = '<{ errors: Boom }>';
const FAIL = '{ fail }';

/** A failure that ends a statement: the rule converts the generator and the statement reads `return fail(...)`. */
const rewritten = (name: string, body: readonly string[], ...out: string[]): InvalidCase => ({
  name: `[migrate-gen][T-1378] ${name}`,
  code: gen(...body),
  filename: 'src/sample.ts',
  errors: [reportAt('autoGen', 2, 11)],
  output: op(BOOM, FAIL, ...out),
});

/** A failure declarator or assignment with no automatic rewrite: `fallbackYield` at the yield, no fix. */
const fallback = (
  name: string,
  body: readonly string[],
  line: number,
  column: number,
): InvalidCase => ({
  name: `[migrate-gen][T-1378] ${name}`,
  code: gen(...body),
  filename: 'src/sample.ts',
  errors: [reportAt('fallbackYield', line, column)],
  output: null,
});

const validCases: InvalidCase[] = [
  rewritten(
    'an unread declarator of a new error becomes return fail',
    ['if (!ok) { const e = yield* new Boom(); }', 'return 1;'],
    'if (!ok) { return fail(new Boom()); }',
    'return 1;',
  ),
  rewritten(
    'an unread declarator of Effect.fail becomes return fail',
    ['if (!ok) { const e = yield* Effect.fail(new Boom()); }', 'return 1;'],
    'if (!ok) { return fail(new Boom()); }',
    'return 1;',
  ),
  rewritten(
    'an unread destructured declarator becomes return fail',
    ['if (!ok) { const { a } = yield* new Boom(); }', 'return 1;'],
    'if (!ok) { return fail(new Boom()); }',
    'return 1;',
  ),
  rewritten(
    'an assignment of a new error to a name becomes return fail',
    ['let e = 0;', 'if (!ok) e = yield* new Boom();', 'return e;'],
    'let e = 0;',
    'if (!ok) return fail(new Boom());',
    'return e;',
  ),
  rewritten(
    'an assignment of Effect.fail to a name or a pattern becomes return fail',
    [
      'let e = 0;',
      'if (!ok) e = yield* Effect.fail(new Boom());',
      'if (!e) [e] = yield* new Boom();',
      'return e;',
    ],
    'let e = 0;',
    'if (!ok) return fail(new Boom());',
    'if (!e) return fail(new Boom());',
    'return e;',
  ),
  rewritten(
    'Effect.fail as a statement becomes return fail like a new error',
    ['if (a) yield* Effect.fail(new Boom());', 'yield* Effect.fail(new Boom());'],
    'if (a) return fail(new Boom());',
    'return fail(new Boom());',
  ),
  rewritten(
    'a declarator in a switch case becomes return fail',
    ['switch (k) {', '  case 1:', '    const e = yield* new Boom();', '}', 'return 1;'],
    'switch (k) {',
    '  case 1:',
    '    return fail(new Boom());',
    '}',
    'return 1;',
  ),
  rewritten(
    'returned failures and a statement without a semicolon keep return fail',
    [
      'if (a) return yield* new Boom();',
      'if (b) return yield* Effect.fail(new Boom());',
      'yield* new Boom()',
    ],
    'if (a) return fail(new Boom());',
    'if (b) return fail(new Boom());',
    'return fail(new Boom())',
  ),
];

const invalidCases: InvalidCase[] = [
  fallback(
    'a declarator of a new error whose binding is read falls back',
    ['const e = yield* new Boom();', 'return e;'],
    3,
    13,
  ),
  fallback(
    'a declarator of Effect.fail whose binding is read falls back',
    ['const e = yield* Effect.fail(new Boom());', 'return e;'],
    3,
    13,
  ),
  fallback(
    'a var read by a function declaration falls back',
    ['var e = yield* new Boom();', 'function g() { return e; }', 'return g;'],
    3,
    11,
  ),
  fallback(
    'a failure in one of several declarators falls back',
    ['const e = yield* new Boom(), f = 2;', 'return f;'],
    3,
    13,
  ),
  fallback(
    'a failure in a for initializer falls back',
    ['for (const e = yield* new Boom(); ;) {}'],
    3,
    18,
  ),
  fallback('a failure assigned to a member falls back', ['obj.e = yield* new Boom();'], 3, 11),
  fallback(
    'a failure in a chained assignment falls back',
    ['let e, f;', 'e = f = yield* new Boom();'],
    4,
    11,
  ),
];

const exceptionalCases: InvalidCase[] = [
  rewritten(
    'a parenthesised failure statement becomes return fail without parentheses',
    ['if (a) (yield* new Boom());', '((yield* Effect.fail(new Boom())));'],
    'if (a) return fail(new Boom());',
    'return fail(new Boom());',
  ),
  {
    name: '[migrate-gen][T-1378] a yield inside the failure operand is rewritten inside return fail',
    code: gen('if (!ok) { const e = yield* new Boom(yield* a); }', 'return 1;'),
    filename: 'src/sample.ts',
    errors: [reportAt('autoGen', 2, 11)],
    output: op(
      '<{ errors: Boom | ErrorOf<typeof a>; deps: Deps<typeof a> }>',
      '{ use, fail }',
      'if (!ok) { return fail(new Boom(await use(a))); }',
      'return 1;',
    ),
  },
  fallback(
    'a yield in the declared pattern of a failure falls back',
    ['const { a = yield* b } = yield* new Boom();'],
    3,
    28,
  ),
  {
    name: '[migrate-gen][T-1378] a sync-proven generator throws for parenthesised, returned and declared failures',
    code: lines(
      HEADER,
      'const f = Effect.fn(function* (k: string) {',
      "  if (k === 'a') (yield* new Boom());",
      "  if (k === 'b') return (yield* new Boom());",
      "  if (k === 'c') { const e = yield* new Boom(); }",
      '  return 1;',
      '});',
      "export const r = Effect.runSync(f('a'));",
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoSyncFunction', 2, 11)],
    output: lines(
      HEADER,
      'const f = (k: string) => {',
      "  if (k === 'a') throw new Boom();",
      "  if (k === 'b') throw new Boom();",
      "  if (k === 'c') { throw new Boom(); }",
      '  return 1;',
      '};',
      "export const r = Effect.runSync(f('a'));",
    ),
  },
];

runRuleCases(
  'migrate-gen-failure-position',
  migrateGenRule,
  { valid: [], invalid: [...validCases, ...invalidCases, ...exceptionalCases] },
  { hosts: ['eslint', 'oxlint'] },
);
