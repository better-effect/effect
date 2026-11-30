/*
Feature: the op spec of a converted resource never reads the type of a generic combinator (T-1338)
  Source: ai-plans/bdd/lint/migrate-resources-op-spec-generic-call.feature.md. A call of `map`, `tap` or `shield` keeps
  the errors and deps of its first (op) argument, so its query is the query of that argument. A call of `mapError` or
  `orElse` changes the error type: the site falls back and keeps its text. Any other call keeps `ReturnType<typeof f>`.

  Scenario (valid): `acquireUseRelease(open, (d) => map(inner(d), f), release)` gets `ErrorOf<ReturnType<typeof inner>>`
    and `Deps<ReturnType<typeof inner>>`; `tap` and nested `map(tap(...))` do the same; `ensuring(map(x, f), cleanup)` gets `typeof x`.
  Scenario (invalid): the use body is `mapError(inner(d), f)` or `orElse(inner(d), g)`: `fallbackResourceShape`, text unchanged.
  Scenario (exceptional): `map` with no argument or with an arrow as its first argument: `fallbackResourceShape`.

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';

const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const RELEASE = '(d) => Effect.sync(() => d.close())';

function converted(use: string, query: string): string {
  return withHeader(
    lines(
      `op<{ errors: ErrorOf<typeof open> | ErrorOf<${query}>; deps: Deps<typeof open> & Deps<${query}> }>('sample_L2')(async ({ use }) => {`,
      '  await using d = await use(resource(open, (d2) => { d2.close(); }));',
      `  return await use(${use});`,
      '});',
    ),
  );
}

const unchanged = (code: string): InvalidCase => ({
  name: `[migrate-resources] ${code} keeps its text`,
  filename: 'src/sample.ts',
  code: withHeader(code),
  errors: [report('fallbackResourceShape')],
  output: null,
});

const invalid: InvalidCase[] = [
  {
    name: '[migrate-resources] map over a call reads the spec of the inner call, not of map',
    filename: 'src/sample.ts',
    code: withHeader(`Effect.acquireUseRelease(open, (d) => map(inner(d), f), ${RELEASE});`),
    errors: [report('autoResource')],
    output: converted('map(inner(d.value), f)', 'ReturnType<typeof inner>'),
  },
  {
    name: '[migrate-resources] tap over a call reads the spec of the inner call',
    filename: 'src/sample.ts',
    code: withHeader(`Effect.acquireUseRelease(open, (d) => tap(inner(d), f), ${RELEASE});`),
    errors: [report('autoResource')],
    output: converted('tap(inner(d.value), f)', 'ReturnType<typeof inner>'),
  },
  {
    name: '[migrate-resources] nested map and tap recurse to the innermost op',
    filename: 'src/sample.ts',
    code: withHeader(
      `Effect.acquireUseRelease(open, (d) => map(tap(inner(d), f), g), ${RELEASE});`,
    ),
    errors: [report('autoResource')],
    output: converted('map(tap(inner(d.value), f), g)', 'ReturnType<typeof inner>'),
  },
  {
    name: '[migrate-resources] map over a plain op name reads typeof of that name',
    filename: 'src/sample.ts',
    code: withHeader(`Effect.acquireUseRelease(open, (d) => map(inner, f), ${RELEASE});`),
    errors: [report('autoResource')],
    output: converted('map(inner, f)', 'typeof inner'),
  },
  {
    name: '[migrate-resources] ensuring over a map call reads typeof of the mapped op',
    filename: 'src/sample.ts',
    code: withHeader('Effect.ensuring(map(x, f), cleanup);'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('sample_L2')(async ({ use }) => {",
        '  try { return await use(map(x, f)); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a call of another function keeps ReturnType of that function',
    filename: 'src/sample.ts',
    code: withHeader(`Effect.acquireUseRelease(open, (d) => read(d), ${RELEASE});`),
    errors: [report('autoResource')],
    output: converted('read(d.value)', 'ReturnType<typeof read>'),
  },
  unchanged(`Effect.acquireUseRelease(open, (d) => mapError(inner(d), f), ${RELEASE});`),
  unchanged(`Effect.acquireUseRelease(open, (d) => orElse(inner(d), g), ${RELEASE});`),
  unchanged('Effect.ensuring(mapError(x, f), cleanup);'),
  unchanged(`Effect.acquireUseRelease(open, (d) => map(), ${RELEASE});`),
  unchanged(`Effect.acquireUseRelease(open, (d) => map(() => d, f), ${RELEASE});`),
];

runRuleCases(
  'migrate-resources generic combinator calls',
  migrateResourcesRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
