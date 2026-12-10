import { reportAt } from '../support/cases.ts';
import { runRuleCases } from '../harness.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';

const source = (...lines: readonly string[]): string =>
  [
    "import * as core from '@better-effect/core';",
    'declare const ready: boolean;',
    'declare const job: Parameters<typeof core.run>[0];',
    'declare const replacement: { use: (n: number) => Promise<void> };',
    'export const sub = core.core.op()(async () => 1);',
    ...lines,
  ].join('\n');

const NAMESPACE_COMPOUND = source(
  'export const main = core.core.op()(async ({ use }) => {',
  '  ready && core.run(job, {});',
  '  ready && core.settle(sub);',
  '  ready ? core.asResult(sub) : core.run(job, {});',
  '  (core.run(job, {}), core.settle(sub));',
  '});',
);

const NAMESPACE_COMPOUND_FIXED = source(
  'export const main = core.core.op()(async ({ use }) => {',
  '  ready && await core.run(job, {});',
  '  ready && await use(core.settle(sub));',
  '  ready ? await use(core.asResult(sub)) : await core.run(job, {});',
  '  (await core.run(job, {}), await use(core.settle(sub)));',
  '});',
);

const NAMESPACE_PLAIN = source(
  'export async function entry(): Promise<void> {',
  '  core.run(job, {});',
  '  void core.run(job, {});',
  '}',
  'export const main = core.op()(async ({ use }) => {',
  '  core.settle(sub);',
  '});',
  'export const result = core.op()(async (ctx) => {',
  '  core.asResult(sub);',
  '});',
);

const NAMESPACE_PLAIN_FIXED = source(
  'export async function entry(): Promise<void> {',
  '  await core.run(job, {});',
  '  await core.run(job, {});',
  '}',
  'export const main = core.op()(async ({ use }) => {',
  '  await use(core.settle(sub));',
  '});',
  'export const result = core.op()(async (ctx) => {',
  '  await ctx.use(core.asResult(sub));',
  '});',
);

const NAMESPACE_UNSAFE_CONTEXT = source(
  'export const main = core.op()(async ({ use }) => {',
  '  const callback = async (use: (value: unknown) => Promise<void>): Promise<void> => {',
  '    core.settle(sub);',
  '    core.run(job, {});',
  '  };',
  '  await callback(use);',
  '});',
  'export const reassigned = core.op()(async (ctx) => {',
  '  ctx = replacement as typeof ctx;',
  '  core.asResult(sub);',
  '});',
  'export const changedUse = core.op()(async (ctx) => {',
  '  ctx.use = replacement.use;',
  '  core.asResult(sub);',
  '});',
);

const NAMESPACE_UNSAFE_CONTEXT_FIXED = source(
  'export const main = core.op()(async ({ use }) => {',
  '  const callback = async (use: (value: unknown) => Promise<void>): Promise<void> => {',
  '    core.settle(sub);',
  '    await core.run(job, {});',
  '  };',
  '  await callback(use);',
  '});',
  'export const reassigned = core.op()(async (ctx) => {',
  '  ctx = replacement as typeof ctx;',
  '  core.asResult(sub);',
  '});',
  'export const changedUse = core.op()(async (ctx) => {',
  '  ctx.use = replacement.use;',
  '  core.asResult(sub);',
  '});',
);

const NAMESPACE_VALID = [
  "import * as core from '@better-effect/core';",
  "import * as other from './other';",
  "import type * as typed from '@better-effect/core';",
  'declare const ready: boolean;',
  'declare const job: Job;',
  'declare const pending: Promise<void>;',
  'await core.run(job, {});',
  'const saved = core.run(job, {});',
  'return core.run(job, {});',
  'core.run(job, {}) && ready;',
  "core['run'](job, {});",
  'core.map(sub, ready);',
  'core.run(1);',
  'other.run(1);',
  'typed.run(1);',
].join('\n');

const NAMESPACE_SHADOWED = [
  'export const main = core.op()(async ({ use }) => {',
  '  const run = (core: { run: (value: number) => Promise<void> }): void => {',
  '    core.run(1);',
  '    ready && core.run(2);',
  '  };',
  '  run({ run: async () => {} });',
  '});',
].join('\n');

const NAMESPACE_LOCAL = [
  'const core = { run: async (_value: number): Promise<void> => {} };',
  'core.run(1);',
].join('\n');

const NAMESPACE_NON_ASYNC = source(
  'function entry(): void {',
  '  core.run(job, {});',
  '}',
  'export const main = core.op()(async () => {',
  '  class Example {',
  '    static { core.run(job, {}); }',
  '  }',
  '});',
);

const NAMESPACE_NO_CONTEXT = source(
  'export const main = core.op()(async () => {',
  '  core.settle(sub);',
  '});',
);

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  {
    valid: [
      {
        name: '[no-floating-op] [regression] namespace binding, call shape and consumed values stay unclaimed',
        code: NAMESPACE_VALID,
      },
      {
        name: '[no-floating-op] [FN-09] [regression] a parameter shadows the core namespace import',
        code: NAMESPACE_SHADOWED,
      },
      {
        name: '[no-floating-op] [FN-10] [regression] a local object named core is ignored',
        code: NAMESPACE_LOCAL,
      },
      {
        name: '[no-floating-op] [FN-11] [regression] a namespace from another module is ignored',
        code: "import * as core from './other';\ncore.run(1);",
      },
      {
        name: '[no-floating-op] [FN-12] [regression] a type-only namespace import is ignored',
        code: "import type * as core from '@better-effect/core';\ncore.run(1);",
      },
      {
        name: '[no-floating-op] [FN-13] [regression] consumed values and unsupported call shapes are ignored',
        code: NAMESPACE_VALID,
      },
    ],
    invalid: [
      {
        name: '[no-floating-op] [FN-07] dropped namespace calls in compound statements get matching fixes',
        code: NAMESPACE_COMPOUND,
        errors: [
          reportAt('floatingCall', 15, 12),
          reportAt('floatingCall', 16, 12),
          reportAt('floatingCall', 17, 12),
          reportAt('floatingCall', 17, 35),
          reportAt('floatingCall', 18, 5),
          reportAt('floatingCall', 18, 25),
        ],
        output: NAMESPACE_COMPOUND_FIXED,
      },
      {
        name: '[no-floating-op] [FN-01] a dropped namespace run call gets an await fix',
        code: NAMESPACE_PLAIN,
        errors: [reportAt('floatingCall', 14, 3)],
        output: NAMESPACE_PLAIN.replace('  void core.run(job, {});', '  void core.run(job, {});')
          .replace('  core.settle(sub);', '  core.settle(sub);')
          .replace('  core.asResult(sub);', '  core.asResult(sub);')
          .replace('  core.run(job, {});', '  await core.run(job, {});'),
      },
      {
        name: '[no-floating-op] [FN-02] a dropped namespace settle call uses the op context',
        code: NAMESPACE_PLAIN,
        errors: [reportAt('floatingCall', 18, 3)],
        output: NAMESPACE_PLAIN_FIXED.replace('  core.run(job, {});', '  core.run(job, {});')
          .replace('  void core.run(job, {});', '  void core.run(job, {});')
          .replace('  core.asResult(sub);', '  core.asResult(sub);')
          .replace('  core.settle(sub);', '  await use(core.settle(sub));'),
      },
      {
        name: '[no-floating-op] [FN-03] a dropped namespace result call uses the context method',
        code: NAMESPACE_PLAIN,
        errors: [reportAt('floatingCall', 21, 3)],
        output: NAMESPACE_PLAIN_FIXED.replace('  core.run(job, {});', '  core.run(job, {});')
          .replace('  void core.run(job, {});', '  void core.run(job, {});')
          .replace('  core.settle(sub);', '  core.settle(sub);')
          .replace('  core.asResult(sub);', '  await ctx.use(core.asResult(sub));'),
      },
      {
        name: '[no-floating-op] [FN-04] void does not consume a dropped namespace run call',
        code: NAMESPACE_PLAIN,
        errors: [reportAt('floatingCall', 15, 8)],
        output: NAMESPACE_PLAIN_FIXED.replace('  core.run(job, {});', '  core.run(job, {});')
          .replace('  void core.run(job, {});', '  await core.run(job, {});')
          .replace('  core.settle(sub);', '  core.settle(sub);')
          .replace('  core.asResult(sub);', '  core.asResult(sub);'),
      },
      {
        name: '[no-floating-op] [FN-05] non-async functions and static blocks have no await fix',
        code: NAMESPACE_NON_ASYNC,
        errors: [reportAt('floatingCall', 8, 3), reportAt('floatingCall', 12, 14)],
      },
      {
        name: '[no-floating-op] [FN-06] settle has no fix without an op context',
        code: NAMESPACE_NO_CONTEXT,
        errors: [reportAt('floatingCall', 8, 3)],
      },
      {
        name: '[no-floating-op] [FN-16] [FN-17] a shadowed or changed context withholds unsafe fixes',
        code: NAMESPACE_UNSAFE_CONTEXT,
        errors: [
          reportAt('floatingCall', 17, 5),
          reportAt('floatingCall', 18, 5),
          reportAt('floatingCall', 24, 3),
          reportAt('floatingCall', 28, 3),
        ],
        output: NAMESPACE_UNSAFE_CONTEXT_FIXED,
        followUp: true,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
