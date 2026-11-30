/*
Feature: core `all(xs.map(f))` with a path callback declares the same op spec entries as `Effect.forEach(xs, f)`
  (T-1382)
  Source: ai-plans/bdd/lint/all-map-path-callback-spec.feature.md (gap found by T-1370). `all`/`race`/`any` over
  `xs.map(f)` read a path callback that is not a core combinator or an `effect` member as `ReturnType<typeof f>`, the
  way `Effect.forEach(xs, f)` reads it; any other callback keeps no entry.

  Scenario (valid): `yield* all(xs.map(deliver))` gives `errors: ErrorOf<Op<unknown, ErrorOf<ReturnType<typeof
    deliver>>, Deps<ReturnType<typeof deliver>>>>` and the matching `deps` entry, the same as
    `yield* Effect.forEach(xs, deliver)`.
  Scenario (valid): `yield* all(xs.map(svc.deliver), { concurrency: 'unbounded' })` gives the entries of
    `ReturnType<typeof svc.deliver>`, the same as `yield* Effect.forEach(xs, svc.deliver, { concurrency: 'unbounded' })`.
  Scenario (valid): `yield* any(xs.map(deliver))` gives the same entries as `all`.
  Scenario (invalid): a callback that is a core combinator (`all(xs.map(settle))`) has no entry and the spec names no
    `typeof settle`.
  Scenario (invalid): a callback that is an `effect` member (`all(xs.map(Effect.succeed))`) has no entry and the spec
    names no `typeof Effect.succeed`.
  Scenario (invalid): a call (`xs.map(make())`), a computed member (`xs.map(svc['deliver'])`) or a second `map`
    argument (`xs.map(deliver, self)`) has no entry.
  Scenario (exceptional): `settle(all(xs.map(deliver)))` reads the inner mapped `all`: the entries of
    `Op<unknown, never, Deps<Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>>>`.
  Scenario (exceptional): `race(xs.map(deliver), extra)` (a second argument `race` does not take) has no entry.

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Effect } from 'effect';",
  "import { all, any, race, settle } from '@better-effect/core';",
);
const q = (path: string): string => `ReturnType<typeof ${path}>`;
const opOf = (path: string): string => `Op<unknown, ErrorOf<${q(path)}>, Deps<${q(path)}>>`;
const mappedSpec = (path: string): string =>
  `<{ errors: ErrorOf<${opOf(path)}>; deps: Deps<${opOf(path)}> }>`;
const settled = `Op<unknown, never, Deps<${opOf('deliver')}>>`;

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
    'all over a list mapped by a path callback states the op type of its calls',
    'a',
    'all(xs.map(deliver))',
    mappedSpec('deliver'),
  ),
  genCase(
    'Effect.forEach with the same path callback states the same entries',
    'b',
    'Effect.forEach(xs, deliver)',
    mappedSpec('deliver'),
  ),
  genCase(
    'all over a list mapped by a member path callback states the op type of its calls',
    'c',
    "all(xs.map(svc.deliver), { concurrency: 'unbounded' })",
    mappedSpec('svc.deliver'),
  ),
  genCase(
    'Effect.forEach with the same member path callback states the same entries',
    'd',
    "Effect.forEach(xs, svc.deliver, { concurrency: 'unbounded' })",
    mappedSpec('svc.deliver'),
  ),
  genCase(
    'any over a list mapped by a path callback states the same entries as all',
    'e',
    'any(xs.map(deliver))',
    mappedSpec('deliver'),
  ),
  genCase('a core combinator callback has no entry (invalid)', 'f', 'all(xs.map(settle))', ''),
  genCase(
    'an effect member callback has no entry (invalid)',
    'g',
    'all(xs.map(Effect.succeed))',
    '',
  ),
  genCase('a call as the callback has no entry (invalid)', 'h', 'all(xs.map(make()))', ''),
  genCase(
    'a computed member callback has no entry (invalid)',
    'i',
    "all(xs.map(svc['deliver']))",
    '',
  ),
  genCase('a second map argument has no entry (invalid)', 'j', 'all(xs.map(deliver, self))', ''),
  genCase(
    'settle over a mapped all reads the inner all (exceptional)',
    'k',
    'settle(all(xs.map(deliver)))',
    `<{ errors: ErrorOf<${settled}>; deps: Deps<${settled}> }>`,
  ),
  genCase(
    'race with a second argument has no entry (exceptional)',
    'l',
    'race(xs.map(deliver), extra)',
    '',
  ),
];

runRuleCases(
  'migrate-gen-all-map-path-callback',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
