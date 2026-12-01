/*
# T-1414: a flatMap over a cache construction that `provide` runs becomes the effect of the memo

Why: after migrate-services wraps `rt.runPromise(Effect.flatMap(Cache.make(...), f))` as `use(provide(Effect.flatMap(...), await use(rt.deps)))`, migrate-cache no longer saw a runner or a `use` around the flatMap, so it reported `fallbackCacheShape` and left `Effect.flatMap` and `Cache.make` in the wrapper. `provide` takes an op and runs it where it stands, exactly like `use`, so `f(memo)` is what it expects, and a new memo per run is what the Effect form built.

Feature: migrate-cache rewrites a flatMap over a construction that is the op of a core `provide`

  Background:
    Given a file that imports `Cache`, `Effect` from 'effect' and `op`, `provide` from '@better-effect/core'

  # valid
  Scenario: the flatMap becomes the callback applied to the memo
    Given `use(provide(Effect.flatMap(Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 }), (cache) => cache('a')), deps))`
    When migrate-cache runs with --fix
    Then it reports `autoMemo` and writes `use(provide(((cache) => cache('a'))(memo(...)), deps))`

  # valid
  Scenario: the same holds for Cache.makeWith with a reference lookup
    Given `Effect.flatMap(Cache.makeWith(fetchItem, { capacity: 10 }), (cache) => cache('a'))` as the op of `provide`
    When migrate-cache runs with --fix
    Then the memo has the typed key parameter and replaces the construction

  # invalid
  Scenario: a flatMap that is not the op of a core provide stays a fallback
    Given the flatMap as the deps argument of `provide`, and inside a plain call
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` and changes nothing

  # exceptional
  Scenario: Effect.map over a construction inside provide stays a fallback
    Given `provide(Effect.map(Cache.make(...), f), deps)`
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` and changes nothing: a mapped value is not an op

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORTS = lines(
  "import { Cache, Effect } from 'effect';",
  "import { op, provide } from '@better-effect/core';",
);
const MAKE = 'Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 })';
const MEMO = 'memo((k: string) => fetchItem(k), { key: (k) => k, capacity: 10 })';
const CALL = "(cache) => cache('a')";
const inProvide = (operand: string): string =>
  lines(IMPORTS, `export const x = op('x')(async ({ use }) => use(provide(${operand}, deps)));`);

const converted = (name: string, code: string, output: string): InvalidCase => ({
  name: `[migrate-cache] ${name}`,
  filename: 'src/sample.ts',
  code,
  errors: [report('autoMemo')],
  output,
});

const fallback = (name: string, code: string): InvalidCase => ({
  name: `[migrate-cache] ${name}`,
  filename: 'src/sample.ts',
  code,
  errors: [report('fallbackCacheShape')],
  output: null,
});

const invalid: InvalidCase[] = [
  converted(
    'a flatMap over Cache.make as the op of provide becomes the callback applied to the memo',
    inProvide(`Effect.flatMap(${MAKE}, ${CALL})`),
    inProvide(`(${CALL})(${MEMO})`),
  ),
  converted(
    'a flatMap over Cache.makeWith with a path lookup becomes the callback applied to a typed memo',
    inProvide(`Effect.flatMap(Cache.makeWith(fetchItem, { capacity: 10 }), ${CALL})`),
    inProvide(
      `(${CALL})(memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 }))`,
    ),
  ),
  fallback(
    'a flatMap that is the deps argument of provide stays a fallback',
    lines(
      IMPORTS,
      `export const x = op('x')(async ({ use }) => use(provide(op, Effect.flatMap(${MAKE}, ${CALL}))));`,
    ),
  ),
  fallback(
    'a flatMap inside a plain call stays a fallback',
    lines(IMPORTS, `export const x = keep(Effect.flatMap(${MAKE}, ${CALL}));`),
  ),
  fallback(
    'an Effect.map over a construction inside provide stays a fallback',
    inProvide(`Effect.map(${MAKE}, (cache) => cache)`),
  ),
];

runRuleCases(
  'migrate-cache rewrites a flatMap over a construction that provide runs (T-1414)',
  migrateCacheRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
