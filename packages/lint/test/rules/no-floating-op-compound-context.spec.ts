import { reportAt } from '../support/cases.ts';
import { compoundSource as source } from '../support/floating-op-compound-source.ts';
import { runRuleCases } from '../harness.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';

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

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  {
    valid: [],
    invalid: [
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
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
