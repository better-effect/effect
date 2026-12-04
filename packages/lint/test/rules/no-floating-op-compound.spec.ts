import { reportAt } from '../support/cases.ts';
import { runRuleCases } from '../harness.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';

const PREAMBLE: readonly string[] = [
  "import * as core from '@better-effect/core';",
  "import { op, run, settle } from '@better-effect/core';",
  'declare const ready: boolean;',
  'declare const cached: number | undefined;',
  'declare const total: number;',
  'declare function done(value: number): void;',
  'declare function save(x: number): Promise<void>;',
  'declare const job: Parameters<typeof run>[0];',
  'declare const replacement: { use: (n: number) => Promise<void> };',
  'type Builder = (name: string) => (body: (c: { use: (n: number) => Promise<void> }) => Promise<void>) => void;',
  'export const sub = op()(async () => 1);',
];

const source = (...lines: readonly string[]): string => [...PREAMBLE, ...lines].join('\n');

const COMPOUND_USE = source(
  'export const main = op()(async ({ use }) => {',
  '  ready && use(sub);',
  '  ready || use(sub);',
  '  cached ?? use(sub);',
  '  void (ready && use(sub));',
  '  ready ? use(sub) : use(sub);',
  '  (use(sub), use(sub));',
  '});',
);

const COMPOUND_USE_FIXED = source(
  'export const main = op()(async ({ use }) => {',
  '  ready && await use(sub);',
  '  ready || await use(sub);',
  '  cached ?? await use(sub);',
  '  void (ready && await use(sub));',
  '  ready ? await use(sub) : await use(sub);',
  '  (await use(sub), await use(sub));',
  '});',
);

const RUN_AND_SETTLE = source(
  'export async function entry(): Promise<void> {',
  '  ready && run(job, {});',
  '}',
  'export const main = op()(async ({ use }) => {',
  '  ready && settle(sub);',
  '});',
);

const RUN_AND_SETTLE_FIXED = source(
  'export async function entry(): Promise<void> {',
  '  ready && await run(job, {});',
  '}',
  'export const main = op()(async ({ use }) => {',
  '  ready && await use(settle(sub));',
  '});',
);

const SYNC_CALLBACK = source(
  'export const main = op()(async ({ use }) => {',
  '  [1].forEach(() => {',
  '    ready && use(sub);',
  '  });',
  '});',
);

const SHADOWED_USE = source(
  "export const main = op('n')(async ({ use }) => {",
  '  const step = async (use: (n: number) => Promise<void>): Promise<void> => {',
  '    ready && settle(sub);',
  '  };',
  '  await step(async () => {});',
  '});',
);

const SHADOWED_CTX = source(
  "export const main = op('m')(async (ctx) => {",
  '  const step = async (ctx: { use: (n: number) => Promise<void> }): Promise<void> => {',
  '    ready && settle(sub);',
  '  };',
  '  await step({ use: async () => {} });',
  '});',
);

const REASSIGNED_CTX = source(
  "export const main = op('r')(async (ctx) => {",
  '  ctx = replacement;',
  '  ready && settle(sub);',
  '});',
);

const REASSIGNED_USE = source(
  "export const main = op('q')(async ({ use }) => {",
  '  use = replacement.use;',
  '  ready && settle(sub);',
  '});',
);

const REPLACED_MEMBER = source(
  "export const main = op('p')(async (ctx) => {",
  '  ctx.use = replacement.use;',
  '  ready && settle(sub);',
  '});',
);

const OBJECT_PATTERN_WRITE = source(
  "export const main = op('a')(async (ctx) => {",
  '  ({ use: ctx.use } = replacement);',
  '  ready && settle(sub);',
  '});',
);

const ARRAY_PATTERN_WRITE = source(
  "export const main = op('b')(async (ctx) => {",
  '  [ctx.use] = [replacement.use];',
  '  ready && settle(sub);',
  '});',
);

const DEFAULTED_TARGET_WRITE = source(
  "export const main = op('c')(async (ctx) => {",
  '  ({ use: ctx.use = replacement.use } = replacement);',
  '  ready && settle(sub);',
  '});',
);

const REST_TARGET_WRITE = source(
  "export const main = op('d')(async (ctx) => {",
  '  ({ ...ctx.use } = replacement);',
  '  ready && settle(sub);',
  '});',
);

const NESTED_PATTERN_WRITE = source(
  "export const main = op('e')(async (ctx) => {",
  '  ({ inner: { use: ctx.use } } = { inner: replacement });',
  '  ready && settle(sub);',
  '});',
);

const UNCHANGED_CTX = source(
  "export const main = op('f')(async (ctx) => {",
  '  ready && settle(sub);',
  '});',
);

const UNCHANGED_CTX_FIXED = source(
  "export const main = op('f')(async (ctx) => {",
  '  ready && await ctx.use(settle(sub));',
  '});',
);

const DEFAULT_VALUE_READ = source(
  "export const main = op('g')(async (ctx) => {",
  '  let other: unknown;',
  '  ({ missing: other = ctx.use } = replacement);',
  '  ready && settle(sub);',
  '});',
);

const DEFAULT_VALUE_READ_FIXED = source(
  "export const main = op('g')(async (ctx) => {",
  '  let other: unknown;',
  '  ({ missing: other = ctx.use } = replacement);',
  '  ready && await ctx.use(settle(sub));',
  '});',
);

const COMPUTED_KEY_READ = source(
  "export const main = op('h')(async (ctx) => {",
  '  let other: unknown;',
  '  ({ [ctx.use.name]: other } = replacement);',
  '  ready && settle(sub);',
  '});',
);

const COMPUTED_KEY_READ_FIXED = source(
  "export const main = op('h')(async (ctx) => {",
  '  let other: unknown;',
  '  ({ [ctx.use.name]: other } = replacement);',
  '  ready && await ctx.use(settle(sub));',
  '});',
);

const OTHER_MEMBER_WRITE = source(
  "export const main = op('i')(async (ctx) => {",
  '  ({ use: ctx.note } = replacement);',
  '  ready && settle(sub);',
  '});',
);

const OTHER_MEMBER_WRITE_FIXED = source(
  "export const main = op('i')(async (ctx) => {",
  '  ({ use: ctx.note } = replacement);',
  '  ready && await ctx.use(settle(sub));',
  '});',
);

const AS_TYPED_MEMBER_WRITE = source(
  "export const main = op('j')(async (ctx) => {",
  '  (ctx.use as typeof ctx.use) = replacement.use;',
  '  ready && settle(sub);',
  '});',
);

const AS_TYPED_CTX_WRITE = source(
  "export const main = op('k')(async (ctx) => {",
  '  (ctx as typeof ctx).use = replacement.use;',
  '  ready && settle(sub);',
  '});',
);

const NON_NULL_CTX_WRITE = source(
  "export const main = op('l')(async (ctx) => {",
  '  ctx!.use = replacement.use;',
  '  ready && settle(sub);',
  '});',
);

const AS_TYPED_CTX_READ = source(
  "export const main = op('s')(async (ctx) => {",
  '  const seen = (ctx as typeof ctx).use;',
  '  ready && settle(sub);',
  '});',
);

const AS_TYPED_CTX_READ_FIXED = source(
  "export const main = op('s')(async (ctx) => {",
  '  const seen = (ctx as typeof ctx).use;',
  '  ready && await ctx.use(settle(sub));',
  '});',
);

const STATIC_BLOCK_COMPOUND = source(
  'export async function outer(): Promise<void> {',
  '  class Example {',
  '    static {',
  '      ready && run(job, {});',
  '    }',
  '  }',
  '}',
);

const STATIC_BLOCK_PLAIN = source(
  'export async function outer2(): Promise<void> {',
  '  class Example2 {',
  '    static {',
  '      run(job, {});',
  '    }',
  '  }',
  '}',
);

const NOT_CLAIMED = source(
  'export const main = op()(async ({ use }) => {',
  '  ready && (await use(sub));',
  '  ready ? await use(sub) : undefined;',
  '  const picked = ready ? use(sub) : use(sub);',
  '  use(sub) && ready;',
  '  ready && holder.use(1);',
  '  ready && use(sub).then(done);',
  '  ready && core.run(job, {});',
  '  const tally = (run: (n: number) => Promise<void>): void => {',
  '    ready && run(7);',
  '  };',
  '  const count = (settle: (n: number) => number): void => {',
  '    ready && settle(8);',
  '  };',
  '  const wrap = (op: Builder): void =>',
  "    op('w')(async ({ use }) => {",
  '      ready && use(9);',
  '    });',
  '  return ready && use(sub);',
  '});',
  'declare const holder: { use: (n: number) => void };',
);

const FOREIGN_USE = [
  "import { use } from 'react';",
  'declare const ready: boolean;',
  'declare const theme: unknown;',
  'ready && use(theme);',
].join('\n');

const SHADOWED_BUILDER_STATEMENT = source(
  'export const main = op()(async () => {',
  '  const wrap = (op: Builder): void => {',
  "    op('w')(async ({ use }) => {",
  '      ready && use(9);',
  '    });',
  '  };',
  '});',
);

const MIXED_SOURCE = source(
  'export const main = op()(async ({ use }) => {',
  '  ready && use(sub);',
  '  ready ? use(sub) : save(1);',
  '  (save(2), total);',
  '  ready && save(3);',
  '  ready && use(sub).then(done);',
  '  ready && core.run(sub, {});',
  '  [1].forEach(() => { ready ? use(sub) : save(4); });',
  '  const later = (use: (n: number) => Promise<void>): void => { ready && use(6); };',
  '  const tally = (run: (n: number) => Promise<void>): void => { ready && run(7); };',
  '  const count = (settle: (n: number) => number): void => { ready && settle(8); };',
  "  const wrap = (op: Builder): void => op('w')(async ({ use }) => { ready && use(9); });",
  '  save(5);',
  '});',
);

const MIXED_SOURCE_FIXED = source(
  'export const main = op()(async ({ use }) => {',
  '  ready && await use(sub);',
  '  ready ? await use(sub) : save(1);',
  '  (save(2), total);',
  '  ready && save(3);',
  '  ready && use(sub).then(done);',
  '  ready && core.run(sub, {});',
  '  [1].forEach(() => { ready ? use(sub) : save(4); });',
  '  const later = (use: (n: number) => Promise<void>): void => { ready && use(6); };',
  '  const tally = (run: (n: number) => Promise<void>): void => { ready && run(7); };',
  '  const count = (settle: (n: number) => number): void => { ready && settle(8); };',
  "  const wrap = (op: Builder): void => op('w')(async ({ use }) => { ready && use(9); });",
  '  save(5);',
  '});',
);

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  {
    valid: [
      {
        name: '[no-floating-op] [regression] values that are awaited, bound, returned, tested, chained or foreign are not claimed',
        code: NOT_CLAIMED,
      },
      {
        name: '[no-floating-op] [regression] values that are awaited, bound, returned, tested, chained or foreign are not claimed: a `use` from react',
        code: FOREIGN_USE,
      },
    ],
    invalid: [
      {
        name: '[no-floating-op] every dropped `use(sub)` of a compound statement is reported on the call and awaited',
        code: COMPOUND_USE,
        errors: [
          reportAt('floatingCall', 13, 12),
          reportAt('floatingCall', 14, 12),
          reportAt('floatingCall', 15, 13),
          reportAt('floatingCall', 16, 18),
          reportAt('floatingCall', 17, 11),
          reportAt('floatingCall', 17, 22),
          reportAt('floatingCall', 18, 4),
          reportAt('floatingCall', 18, 14),
        ],
        output: COMPOUND_USE_FIXED,
      },
      {
        name: '[no-floating-op] dropped `run` and `settle` calls imported by name are awaited, `settle` through `use`',
        code: RUN_AND_SETTLE,
        errors: [reportAt('floatingCall', 13, 12), reportAt('floatingCall', 16, 12)],
        output: RUN_AND_SETTLE_FIXED,
      },
      {
        name: '[no-floating-op] in a callback that is not async the report has no fix',
        code: SYNC_CALLBACK,
        errors: [reportAt('floatingCall', 14, 14)],
        output: null,
      },
      {
        name: "[no-floating-op] the wrapping fix is withheld when the context access at the statement is not the op's own: a shadowing `use`",
        code: SHADOWED_USE,
        errors: [reportAt('floatingCall', 14, 14)],
        output: null,
      },
      {
        name: "[no-floating-op] the wrapping fix is withheld when the context access at the statement is not the op's own: a shadowing `ctx`",
        code: SHADOWED_CTX,
        errors: [reportAt('floatingCall', 14, 14)],
        output: null,
      },
      {
        name: "[no-floating-op] the wrapping fix is withheld when the context access at the statement is not the op's own: a reassigned `ctx`",
        code: REASSIGNED_CTX,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: "[no-floating-op] the wrapping fix is withheld when the context access at the statement is not the op's own: a reassigned `use`",
        code: REASSIGNED_USE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: "[no-floating-op] the wrapping fix is withheld when the context access at the statement is not the op's own: a replaced `ctx.use`",
        code: REPLACED_MEMBER,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] a destructuring assignment that writes `ctx.use` withholds the wrapping fix (#1075): an object pattern',
        code: OBJECT_PATTERN_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] a destructuring assignment that writes `ctx.use` withholds the wrapping fix (#1075): an array pattern',
        code: ARRAY_PATTERN_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] a destructuring assignment that writes `ctx.use` withholds the wrapping fix (#1075): a defaulted target',
        code: DEFAULTED_TARGET_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] a destructuring assignment that writes `ctx.use` withholds the wrapping fix (#1075): a rest target',
        code: REST_TARGET_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] a destructuring assignment that writes `ctx.use` withholds the wrapping fix (#1075): a nested pattern',
        code: NESTED_PATTERN_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] an unchanged context, or one whose `use` is only read by a pattern, keeps the wrapping fix (#1075): an unchanged context',
        code: UNCHANGED_CTX,
        errors: [reportAt('floatingCall', 13, 12)],
        output: UNCHANGED_CTX_FIXED,
      },
      {
        name: '[no-floating-op] an unchanged context, or one whose `use` is only read by a pattern, keeps the wrapping fix (#1075): a read in a default value',
        code: DEFAULT_VALUE_READ,
        errors: [reportAt('floatingCall', 15, 12)],
        output: DEFAULT_VALUE_READ_FIXED,
      },
      {
        name: '[no-floating-op] an unchanged context, or one whose `use` is only read by a pattern, keeps the wrapping fix (#1075): a read in a computed key',
        code: COMPUTED_KEY_READ,
        errors: [reportAt('floatingCall', 15, 12)],
        output: COMPUTED_KEY_READ_FIXED,
      },
      {
        name: '[no-floating-op] an unchanged context, or one whose `use` is only read by a pattern, keeps the wrapping fix (#1075): a write of another member',
        code: OTHER_MEMBER_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: OTHER_MEMBER_WRITE_FIXED,
      },
      {
        name: '[no-floating-op] [regression] a write of `ctx.use` through a type wrapper withholds the wrapping fix (#605): an `as` around the member',
        code: AS_TYPED_MEMBER_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] [regression] a write of `ctx.use` through a type wrapper withholds the wrapping fix (#605): an `as` around `ctx`',
        code: AS_TYPED_CTX_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] [regression] a write of `ctx.use` through a type wrapper withholds the wrapping fix (#605): a non-null assertion on `ctx`',
        code: NON_NULL_CTX_WRITE,
        errors: [reportAt('floatingCall', 14, 12)],
        output: null,
      },
      {
        name: '[no-floating-op] [regression] a read of `use` through a type wrapper keeps the wrapping fix (#605)',
        code: AS_TYPED_CTX_READ,
        errors: [reportAt('floatingCall', 14, 12)],
        output: AS_TYPED_CTX_READ_FIXED,
      },
      {
        name: '[no-floating-op] a class static block never gets `await`: the compound statement',
        code: STATIC_BLOCK_COMPOUND,
        errors: [reportAt('floatingCall', 15, 16)],
        output: null,
      },
      {
        name: '[no-floating-op] a class static block never gets `await`: the plain statement',
        code: STATIC_BLOCK_PLAIN,
        errors: [reportAt('floatingCall', 15, 7)],
        output: null,
      },
      {
        name: '[no-floating-op] [regression] the statement form of the shadowed builder keeps only its plain report',
        code: SHADOWED_BUILDER_STATEMENT,
        errors: [reportAt('floatingOp', 14, 5)],
        output: null,
      },
      {
        name: '[no-floating-op] no-floating-op claims exactly the values that no-orphan-promise leaves out',
        code: MIXED_SOURCE,
        errors: [
          reportAt('floatingCall', 13, 12),
          reportAt('floatingCall', 14, 11),
          reportAt('floatingCall', 19, 31),
        ],
        output: MIXED_SOURCE_FIXED,
        followUp: true,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-orphan-promise (compound)',
  noOrphanPromiseRule,
  {
    valid: [],
    invalid: [
      {
        name: '[no-orphan-promise] no-orphan-promise judges every other dropped value on the value itself',
        code: MIXED_SOURCE,
        errors: [
          reportAt('orphanPromise', 14, 22),
          reportAt('orphanPromise', 15, 4),
          reportAt('orphanPromise', 16, 12),
          reportAt('orphanPromise', 17, 12),
          reportAt('orphanPromise', 18, 12),
          reportAt('orphanPromise', 19, 42),
          reportAt('orphanPromise', 20, 73),
          reportAt('orphanPromise', 21, 73),
          reportAt('orphanPromise', 23, 77),
          reportAt('orphanPromise', 24, 3),
        ],
      },
    ],
  },
  { hosts: ['eslint'], typed: true },
);
