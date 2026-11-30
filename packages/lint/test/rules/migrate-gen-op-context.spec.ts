/*
Feature: migrate-gen keeps the op context parameter lint-clean (T-1391)
  As the migrate-gen rule
  I want every op body to destructure only the context members it reads, and a nested op to use names that hide nothing
  So that the migrated code passes the project's own `no-unused-vars` and `no-shadow` without a hand edit

  Background:
    Given a file that imports `op` from `@better-effect/core`
    And an op tree that reads no Effect binding any more (every other rule is done with it)

  Scenario: a member the body never reads is dropped
    Given `op('a')(async ({ use, deps }) => deps.store.read())`
    When the rule runs with --fix
    Then the parameter is `{ deps }`

  Scenario: a parameter whose members are all unread is removed
    Given `op('a')(async ({ use }) => 1)`
    When the rule runs with --fix
    Then the body is `async () => 1`

  Scenario: a nested op renames the members that hide the outer op's members
    Given an op `async ({ use, deps, now })` that declares `op('attempt')(async ({ use, fail, now }) => ...)` in its body
    When the rule runs with --fix
    Then the nested parameter is `{ use: use2, fail, now: now2 }`
    And every read of `use` and `now` inside the nested body reads `use2` and `now2`
    And the outer op is unchanged

  Scenario: a shorthand read of a renamed member keeps its property name
    Given a nested op `async ({ deps }) => build({ deps })` inside an op that destructures `deps`
    When the rule runs with --fix
    Then the nested op reads `async ({ deps: deps2 }) => build({ deps: deps2 })`

  Scenario: an outer member that is dropped no longer counts as hidden
    Given an outer op `async ({ use, deps })` that never reads `use`, around a nested op `async ({ use, fail })`
    When the rule runs with --fix
    Then the outer parameter is `{ deps }`
    And the nested op keeps `{ use, fail }`

  Scenario: a member that hides a module binding is renamed past the names the file takes
    Given a module that imports `use` and declares `use2`, and an op `async ({ use }) => use(job)`
    When the rule runs with --fix
    Then the op reads `async ({ use: use3 }) => use3(job)`

  Scenario: three nested ops get distinct fresh names in one pass (exceptional)
    Given an op `async ({ use, fail })` holding an op `async ({ use })` holding an op `async ({ use, fail })`
    When the rule runs with --fix
    Then the middle op becomes `{ use: use2 }` and the inner op `{ use: use3, fail: fail2 }`
    And a second run reports nothing

  Scenario: an op body that reads all of its members is left alone (valid)
    Given `op('a')(async ({ use, deps }) => use(deps.job))` or a nested op whose members were renamed before
    When the rule runs
    Then nothing is reported

  Scenario: a member read only inside a nested plain function is kept (exceptional)
    Given `op('a')(async ({ use }) => { const run = () => use(job); return run(); })`
    When the rule runs
    Then nothing is reported

  Scenario: an op tree that still reads Effect is left for a later pass (invalid)
    Given `op('a')(async ({ use, deps }) => use(Effect.succeed(1)))` in a file that imports `Effect` from `effect`
    When the rule runs
    Then no context tidy is reported

  Scenario: a function that is not the core `op`, or a typed context parameter, is left alone (invalid)
    Given a local `op` helper with `async ({ use }) => 1`, or a core op with `async ({ use }: Ctx) => 1`
    When the rule runs
    Then nothing is reported

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const CORE = "import { op } from '@better-effect/core';";

const valid: ValidCase[] = [
  {
    name: '[migrate-gen][T-1391] an op body that reads all of its members is left alone',
    code: lines(CORE, "export const a = op('a')(async ({ use, deps }) => use(deps.job));"),
  },
  {
    name: '[migrate-gen][T-1391] a nested op whose members were renamed before is left alone',
    code: lines(
      CORE,
      "export const a = op('a')(async ({ use }) => {",
      "  const inner = op('inner')(async ({ use: use2 }) => use2(job));",
      '  return await use(inner);',
      '});',
    ),
  },
  {
    name: '[migrate-gen][T-1391] a member read only inside a nested plain function is kept (exceptional)',
    code: lines(
      CORE,
      "export const a = op('a')(async ({ use }) => {",
      '  const run = () => use(job);',
      '  return run();',
      '});',
    ),
  },
  {
    name: '[migrate-gen][T-1391] a local op helper is not the core op (invalid)',
    code: lines(
      'const op = (name: string) => (body: (ctx: { use: unknown }) => Promise<number>) => body;',
      "export const a = op('a')(async ({ use }) => 1);",
    ),
  },
  {
    name: '[migrate-gen][T-1391] an op tree that still reads Effect is left for a later pass (invalid)',
    code: lines(
      CORE,
      "import { Effect } from 'effect';",
      "export const a = op('a')(async ({ use, deps }) => use(Effect.succeed(1)));",
    ),
  },
  {
    name: '[migrate-gen][T-1391] a typed context parameter is left alone (invalid)',
    code: lines(CORE, "export const a = op('a')(async ({ use }: Ctx) => 1);"),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen][T-1391] a member the body never reads is dropped',
    code: lines(CORE, "export const a = op('a')(async ({ use, deps }) => deps.store.read());"),
    errors: [reportAt('autoOpContext', 2, 33)],
    output: lines(CORE, "export const a = op('a')(async ({ deps }) => deps.store.read());"),
  },
  {
    name: '[migrate-gen][T-1391] a parameter whose members are all unread is removed',
    code: lines(CORE, "export const a = op('a')(async ({ use }) => 1);"),
    errors: [reportAt('autoOpContext', 2, 33)],
    output: lines(CORE, "export const a = op('a')(async () => 1);"),
  },
  {
    name: '[migrate-gen][T-1391] a nested op renames the members that hide the outer op members',
    code: lines(
      CORE,
      "export const deliver = op('deliver')(async ({ use, deps, now }) => {",
      '  const startedAt = now();',
      "  const attempt = op('attempt')(async ({ use, fail, now }) => {",
      '    if (now() > startedAt) return fail(new Late());',
      '    return await use(deps.delivery.send());',
      '  });',
      '  return await use(attempt);',
      '});',
    ),
    errors: [reportAt('autoOpContext', 4, 40)],
    output: lines(
      CORE,
      "export const deliver = op('deliver')(async ({ use, deps, now }) => {",
      '  const startedAt = now();',
      "  const attempt = op('attempt')(async ({ use: use2, fail, now: now2 }) => {",
      '    if (now2() > startedAt) return fail(new Late());',
      '    return await use2(deps.delivery.send());',
      '  });',
      '  return await use(attempt);',
      '});',
    ),
  },
  {
    name: '[migrate-gen][T-1391] a shorthand read of a renamed member keeps its property name',
    code: lines(
      CORE,
      "export const a = op('a')(async ({ use, deps }) => {",
      "  const inner = op('inner')(async ({ deps }) => build({ deps }));",
      '  return await use(inner) + deps.size;',
      '});',
    ),
    errors: [reportAt('autoOpContext', 3, 36)],
    output: lines(
      CORE,
      "export const a = op('a')(async ({ use, deps }) => {",
      "  const inner = op('inner')(async ({ deps: deps2 }) => build({ deps: deps2 }));",
      '  return await use(inner) + deps.size;',
      '});',
    ),
  },
  {
    name: '[migrate-gen][T-1391] an outer member that is dropped no longer counts as hidden',
    code: lines(
      CORE,
      "export const layer = op('layer')(async ({ use, deps }) => {",
      '  const config = deps.config;',
      '  return {',
      "    get: op('get')(async ({ use, fail }) => {",
      '      const secret = await use(read(config));',
      "      return secret === '' ? fail(new Unseeded()) : secret;",
      '    }),',
      '  };',
      '});',
    ),
    errors: [reportAt('autoOpContext', 2, 41)],
    output: lines(
      CORE,
      "export const layer = op('layer')(async ({ deps }) => {",
      '  const config = deps.config;',
      '  return {',
      "    get: op('get')(async ({ use, fail }) => {",
      '      const secret = await use(read(config));',
      "      return secret === '' ? fail(new Unseeded()) : secret;",
      '    }),',
      '  };',
      '});',
    ),
  },
  {
    name: '[migrate-gen][T-1391] a member that hides a module binding is renamed past the names the file takes',
    code: lines(
      CORE,
      "import { use } from 'react';",
      'const use2 = use;',
      "export const a = op('a')(async ({ use }) => use(job));",
    ),
    errors: [reportAt('autoOpContext', 4, 33)],
    output: lines(
      CORE,
      "import { use } from 'react';",
      'const use2 = use;',
      "export const a = op('a')(async ({ use: use3 }) => use3(job));",
    ),
  },
  {
    name: '[migrate-gen][T-1391] three nested ops get distinct fresh names in one pass (exceptional)',
    code: lines(
      CORE,
      "export const ensure = op('ensure')(async ({ use, fail }) => {",
      '  if (!url) return fail(new Missing());',
      "  return await use(op('seed')(async ({ use }) => {",
      '    const o = await use(settle(write()));',
      "    if (o.kind === 'ok') return o.value;",
      "    return await use(op('compensate')(async ({ use, fail }) => {",
      '      await use(remove());',
      '      return fail(new SeedFailed());',
      '    }));',
      '  }));',
      '});',
    ),
    errors: [report('autoOpContext'), report('autoOpContext')],
    output: lines(
      CORE,
      "export const ensure = op('ensure')(async ({ use, fail }) => {",
      '  if (!url) return fail(new Missing());',
      "  return await use(op('seed')(async ({ use: use2 }) => {",
      '    const o = await use2(settle(write()));',
      "    if (o.kind === 'ok') return o.value;",
      "    return await use2(op('compensate')(async ({ use: use3, fail: fail2 }) => {",
      '      await use3(remove());',
      '      return fail2(new SeedFailed());',
      '    }));',
      '  }));',
      '});',
    ),
  },
];

runRuleCases('migrate-gen', migrateGenRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
