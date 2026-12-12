import { reportAt } from '../support/cases.ts';
import { runRuleCases } from '../harness.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';

const source = (...lines: readonly string[]): string =>
  [
    "import { op } from '@better-effect/core'; import * as core from '@better-effect/core';",
    'declare const ready: boolean;',
    'declare const job: Parameters<typeof core.run>[0];',
    'declare const replacement: { use: (n: number) => Promise<void> };',
    'export const sub = op()(async () => 1);',
    ...lines,
  ].join('\n');

const NAMESPACE_COMPOUND = source(
  'export const main = op()(async ({ use }) => {',
  '  ready && core.run(job, {});',
  '  ready && core.settle(sub);',
  '  ready ? core.asResult(sub) : core.run(job, {});',
  '  (core.run(job, {}), core.settle(sub));',
  '});',
);

const NAMESPACE_COMPOUND_FIXED = source(
  'export const main = op()(async ({ use }) => {',
  '  ready && await core.run(job, {});',
  '  ready && await use(core.settle(sub));',
  '  ready ? await use(core.asResult(sub)) : await core.run(job, {});',
  '  (await core.run(job, {}), await use(core.settle(sub)));',
  '});',
);

const RUN = source('export async function entry(): Promise<void> {', '  core.run(job, {});', '}');
const SETTLE = source(
  'export const main = op()(async ({ use }) => {',
  '  core.settle(sub);',
  '});',
);
const AS_RESULT = source(
  'export const result = op()(async (ctx) => {',
  '  core.asResult(sub);',
  '});',
);
const VOID_RUN = source(
  'export async function entry(): Promise<void> {',
  '  void core.run(job, {});',
  '}',
);

const RUN_FIXED = source(
  'export async function entry(): Promise<void> {',
  '  await core.run(job, {});',
  '}',
);
const SETTLE_FIXED = source(
  'export const main = op()(async ({ use }) => {',
  '  await use(core.settle(sub));',
  '});',
);
const AS_RESULT_FIXED = source(
  'export const result = op()(async (ctx) => {',
  '  await ctx.use(core.asResult(sub));',
  '});',
);
const VOID_RUN_FIXED = source(
  'export async function entry(): Promise<void> {',
  '  await core.run(job, {});',
  '}',
);

const NAMESPACE_UNSAFE_CONTEXT = source(
  'export const main = op()(async ({ use }) => {',
  '  const callback = async (use: (value: unknown) => Promise<void>): Promise<void> => {',
  '    core.settle(sub);',
  '    core.run(job, {});',
  '  };',
  '  await callback(use);',
  '});',
);

const NAMESPACE_UNSAFE_CONTEXT_FIXED = source(
  'export const main = op()(async ({ use }) => {',
  '  const callback = async (use: (value: unknown) => Promise<void>): Promise<void> => {',
  '    core.settle(sub);',
  '    await core.run(job, {});',
  '  };',
  '  await callback(use);',
  '});',
);

const NAMESPACE_CHANGED_CONTEXT = source(
  'export const reassigned = op()(async (ctx) => {',
  '  ctx = replacement as typeof ctx;',
  '  core.asResult(sub);',
  '});',
  'export const changedUse = op()(async (ctx) => {',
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
  'other.run(1);',
  'typed.run(1);',
].join('\n');

const NAMESPACE_SHADOWED = [
  "import { op } from '@better-effect/core';",
  "import * as core from '@better-effect/core';",
  'export const main = op()(async ({ use }) => {',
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
  'export const main = op()(async () => {',
  '  class Example {',
  '    static { core.run(job, {}); }',
  '  }',
  '});',
);

const NAMESPACE_NO_CONTEXT = source(
  'export const main = op()(async () => {',
  '  core.settle(sub);',
  '});',
);

runRuleCases(
  'no-floating-op (namespace)',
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
        name: '[no-floating-op] [FN-13] [regression] consumed namespace call shapes stay unreported',
        code: [
          "import * as core from '@better-effect/core';",
          'declare const job: Job;',
          'declare const ready: boolean;',
          'declare const sub: Op<void>;',
          'await core.run(job, {});',
          'const saved = core.run(job, {});',
          'return core.run(job, {});',
          'core.run(job, {}) && ready;',
          "core['run'](job, {});",
          'core.map(sub, done);',
        ].join('\n'),
      },
    ],
    invalid: [
      {
        name: '[no-floating-op] [FN-07] dropped namespace calls in compound statements get matching fixes',
        code: NAMESPACE_COMPOUND,
        errors: [
          reportAt('floatingCall', 7, 12),
          reportAt('floatingCall', 8, 12),
          reportAt('floatingCall', 9, 11),
          reportAt('floatingCall', 9, 32),
          reportAt('floatingCall', 10, 4),
          reportAt('floatingCall', 10, 23),
        ],
        output: NAMESPACE_COMPOUND_FIXED,
      },
      {
        name: '[no-floating-op] [FN-01] a dropped namespace run call gets an await fix',
        code: RUN,
        errors: [reportAt('floatingCall', 7, 3)],
        output: RUN_FIXED,
      },
      {
        name: '[no-floating-op] [FN-02] a dropped namespace settle call uses the op context',
        code: SETTLE,
        errors: [reportAt('floatingCall', 7, 3)],
        output: SETTLE_FIXED,
      },
      {
        name: '[no-floating-op] [FN-03] a dropped namespace result call uses the context method',
        code: AS_RESULT,
        errors: [reportAt('floatingCall', 7, 3)],
        output: AS_RESULT_FIXED,
      },
      {
        name: '[no-floating-op] [FN-04] void does not consume a dropped namespace run call',
        code: VOID_RUN,
        errors: [reportAt('floatingCall', 7, 3)],
        output: VOID_RUN_FIXED,
      },
      {
        name: '[no-floating-op] [FN-05] non-async functions and static blocks have no await fix',
        code: NAMESPACE_NON_ASYNC,
        errors: [reportAt('floatingCall', 7, 3), reportAt('floatingCall', 11, 14)],
        output: null,
      },
      {
        name: '[no-floating-op] [FN-06] settle has no fix without an op context',
        code: NAMESPACE_NO_CONTEXT,
        errors: [reportAt('floatingCall', 7, 3)],
        output: null,
      },
      {
        name: '[no-floating-op] [FN-16] a shadowed callback context withholds an unsafe fix',
        code: NAMESPACE_UNSAFE_CONTEXT,
        errors: [reportAt('floatingCall', 8, 5), reportAt('floatingCall', 9, 5)],
        output: NAMESPACE_UNSAFE_CONTEXT_FIXED,
        followUp: true,
      },
      {
        name: '[no-floating-op] [FN-17] a changed op context withholds unsafe fixes',
        code: NAMESPACE_CHANGED_CONTEXT,
        errors: [reportAt('floatingCall', 8, 3), reportAt('floatingCall', 12, 3)],
        output: null,
        followUp: true,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-orphan-promise (namespace)',
  noOrphanPromiseRule,
  {
    valid: [],
    invalid: [
      {
        name: '[no-orphan-promise] [FN-08] namespace calls in compound expressions and a shadowed callback are reported',
        code: [
          "import { op } from '@better-effect/core';",
          "import * as core from '@better-effect/core';",
          'declare const ready: boolean;',
          'declare const job: Parameters<typeof core.run>[0];',
          'declare const sub: Op<void>;',
          'export const main = op()(async ({ use }) => {',
          '  ready && core.run(job, {});',
          '  ready && core.settle(sub);',
          '  ready ? core.asResult(sub) : core.run(job, {});',
          '  (core.run(job, {}), core.settle(sub));',
          '  ready && core.runOrThrow(sub);',
          '  const run = (core: { run: (value: number) => Promise<void> }): void => {',
          '    ready && core.run(8);',
          '  };',
          '  run({ run: async () => {} });',
          '});',
        ].join('\n'),
        errors: [reportAt('orphanPromise', 11, 12), reportAt('orphanPromise', 13, 14)],
      },
    ],
  },
  { hosts: ['eslint'], typed: true },
);
