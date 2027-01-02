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
    name: '[migrate-gen][T-1391] a parameter that hides the core op is not the core op (invalid)',
    code: lines(CORE, "export const f = (op: Local) => op('a')(async ({ use }) => 1);"),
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
