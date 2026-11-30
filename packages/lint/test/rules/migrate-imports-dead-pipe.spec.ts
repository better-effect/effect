/*
# Feature: migrate-imports drops a bare `pipe` import that nothing reads (packages/lint, src/rules/migrate-imports/scan.ts)

Task T-1399 (GAP, found by T-1394). `pipe` is a bare top-level name of 'effect', not a module, so migrate-imports reports
its import (`fallbackModule`, key `pipe`) and leaves it for the owner. Once migrate-pipe has unfolded every `pipe(...)`
(for example `pipe(Cache.make(...), Effect.runSync)`), the import has no reference left and is dead like any other
effect specifier.

```gherkin
Feature: migrate-imports drops a bare pipe import with no reference left

  # valid
  Scenario: a pipe import with no reference is removed
    Given `import { pipe } from 'effect'` and no use of `pipe`, alone or next to a used `Effect`
    When the rule runs with --fix
    Then it reports `autoRemoveSpecifier` with name `pipe` and deletes the specifier (the whole declaration when alone)

  # valid
  Scenario: a renamed pipe import with no reference is removed
    Given `import { pipe as flow } from 'effect'` and no use of `flow`
    When the rule runs with --fix
    Then it reports `autoRemoveSpecifier` with name `flow` and deletes the declaration

  # invalid
  Scenario: a pipe import that is still read stays reported for the owner
    Given `import { pipe } from 'effect'` and `pipe(1, inc)`
    When the rule runs
    Then it reports `fallbackModule` at 1:10 and changes nothing

  # exceptional
  Scenario: an unused import of a module without an automatic path is still reported, not removed
    Given `import { Stream } from 'effect'` with no use of `Stream`
    When the rule runs
    Then it reports `fallbackModule` at 1:10 and changes nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const removed: InvalidCase[] = [
  {
    name: '[migrate-imports] a pipe import with no reference is removed',
    code: lines("import { pipe } from 'effect';", 'export const n = 1;'),
    errors: [report('autoRemoveSpecifier', { name: 'pipe' })],
    output: 'export const n = 1;',
  },
  {
    name: '[migrate-imports] an unused pipe next to a used Effect loses its specifier only',
    code: lines("import { Effect, pipe } from 'effect';", 'export const n = Effect.partition;'),
    errors: [report('autoRemoveSpecifier', { name: 'pipe' }), report('fallbackMember')],
    output: lines("import { Effect } from 'effect';", 'export const n = Effect.partition;'),
    // `Effect.partition` stays a manual member in the output, so the output is not clean.
    followUp: true,
  },
  {
    name: '[migrate-imports] a renamed pipe import with no reference is removed',
    code: lines("import { pipe as flow } from 'effect';", 'export const n = 1;'),
    errors: [report('autoRemoveSpecifier', { name: 'flow' })],
    output: 'export const n = 1;',
  },
];

const kept: InvalidCase[] = [
  {
    name: '[migrate-imports] a pipe import that is still read stays reported for the owner',
    code: lines("import { pipe } from 'effect';", 'export const n = pipe(1, inc);'),
    errors: [reportAt('fallbackModule', 1, 10)],
    output: null,
  },
  {
    name: '[migrate-imports] an unused import of a module without an automatic path is still reported',
    code: lines("import { Stream } from 'effect';", 'export const n = 1;'),
    errors: [reportAt('fallbackModule', 1, 10)],
    output: null,
  },
];

runRuleCases(
  'migrate-imports drops a dead bare pipe import (T-1399)',
  migrateImportsRule,
  { valid: [], invalid: [...removed, ...kept] },
  { hosts: ['eslint', 'oxlint'] },
);
