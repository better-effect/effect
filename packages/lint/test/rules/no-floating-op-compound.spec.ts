/*
Feature: @better-effect/no-floating-op and no-orphan-promise, values dropped by a compound statement
  As an author of ops
  I want a result that a compound statement throws away reported once, on the value
  So that a lost failure is found and the report says which call to await

  Governing rules: DL-137, D-37, Q-U-P02-42, QG-10 G1 and G3; catalogue rows 1 (no-floating-op) and 33 (no-orphan-promise).
  Dropped values: the right side of `&&`, `||` and `??`, both branches of `?:` and every element of a comma expression, through parentheses and nesting; never a test position. The kit helper that lists them has its own scenarios in `ai-plans/bdd/lint/kit-dropped-values.feature.md`.
  Owned by no-floating-op: a direct call whose callee is bound to the context parameter of the enclosing op body (`use`, `ctx.use`), where the builder of that body is bound to the core `op` import; or a call of `run`, `settle` or `asResult` bound to a named import from `@better-effect/core`. A shadowing parameter or local, or a shadowed builder, is not owned.
  Left to no-orphan-promise: every other thenable dropped value, reported on the value itself. That includes shadowed names and builders, `.then` chains (until #607) and namespace calls such as `core.run(...)` (until #621).
  Plain statements: unchanged in both rules, except that a class static block never gets a fix.
  Report and fix: message id `floatingCall` on the call. The fix writes `await` in front of the call, only where the nearest function is async (or at module top level) and no class static block comes first. For `settle` and `asResult` it wraps the call as `await use(...)` or `await ctx.use(...)`, only when that access, looked up from the statement, is the parameter of the enclosing op body, the parameter is never written, and for `ctx.use` nothing writes the `use` member of `ctx`, a destructuring target included. Reading `ctx.use` in a default value or a computed key of a pattern is not a write.

  Background:
    Given the rules `no-floating-op` and `no-orphan-promise` are enabled at severity error
    And `op`, `run` and `settle` are imported by name from `@better-effect/core`, and `core` is its namespace import
    And `sub` is an op whose result is a number, and `save` returns a promise
    And the hosts are ESLint 10 and oxlint for `no-floating-op`, and ESLint 10 with type information for `no-orphan-promise`

  @DL-137 @fix:auto
  Scenario: every dropped `use(sub)` of a compound statement is reported on the call and awaited
    Given an async op body with `ready && use(sub)`, `ready || use(sub)`, `cached ?? use(sub)`, `void (ready && use(sub))`, `ready ? use(sub) : use(sub)` and `(use(sub), use(sub))`
    When no-floating-op runs
    Then it reports `floatingCall` eight times, once on each `use(sub)`
    And one fix pass writes `await` in front of each of those calls, so the two calls of the comma expression run one after the other
    And a second pass reports nothing

  @DL-137 @fix:auto
  Scenario: dropped `run` and `settle` calls imported by name are awaited, `settle` through `use`
    Given `ready && run(job, {})` in an exported async function and `ready && settle(sub)` in an async op body
    When no-floating-op runs
    Then it reports `floatingCall` on each call
    And the fixes give `ready && await run(job, {})` and `ready && await use(settle(sub))`

  @DL-137 @fix:none
  Scenario: in a callback that is not async the report has no fix
    Given `ready && use(sub)` inside a callback of `[1].forEach` in an op body, a callback that is not async
    When no-floating-op runs
    Then it reports `floatingCall` with no fix

  @DL-137 @fix:none
  Scenario: the wrapping fix is withheld when the context access at the statement is not the op's own
    Given `ready && settle(sub)` dropped in an async nested callback whose parameter shadows the destructured `use`, and in one whose parameter shadows `ctx`
    And in an op body after `ctx = replacement`, in one after `use = replacement.use`, and in one after `ctx.use = replacement.use`
    When no-floating-op runs
    Then each reports `floatingCall` on `settle(sub)` with no fix

  @DL-137 @fix:none
  Scenario: a destructuring assignment that writes `ctx.use` withholds the wrapping fix (#1075)
    Given an op body that, before `ready && settle(sub)`, writes `ctx.use` through an object pattern, through an array pattern, through a target with a default value, through an object rest target or through a nested pattern
    When no-floating-op runs
    Then each reports `floatingCall` on `settle(sub)` with no fix

  @DL-137 @fix:auto
  Scenario: an unchanged context, or one whose `use` is only read by a pattern, keeps the wrapping fix (#1075)
    Given an op body with `ready && settle(sub)` through the context parameter `ctx`
    And such bodies that first read `ctx.use` in a default value of a pattern or in a computed key of a pattern, or write another member of `ctx` through a pattern
    When no-floating-op runs
    Then each reports `floatingCall` and the fix gives `ready && await ctx.use(settle(sub))`

  @DL-137 @fix:none
  Scenario: a class static block never gets `await`
    Given `ready && run(job, {})` in a static block of a class inside an async function, and the plain statement `run(job, {})` in the same place
    When no-floating-op runs
    Then each reports `floatingCall` on `run(job, {})` with no fix

  @DL-137 @fix:none
  Scenario: values that are awaited, bound, returned, tested, chained or foreign are not claimed
    Given `ready && (await use(sub))`, `ready ? await use(sub) : undefined`, `const picked = ready ? use(sub) : use(sub)`, `return ready && use(sub)`, `use(sub) && ready`, `ready && holder.use(1)`, `ready && use(sub).then(done)` and `ready && core.run(job, {})` in an op body
    And `ready && use(theme)` with `use` imported from `react`
    And `ready && run(7)` and `ready && settle(8)` where a parameter shadows the core import
    And `ready && use(9)` in a body whose builder `op` is a parameter, in a function whose expression body is that build
    When no-floating-op runs
    Then nothing is reported

  @DL-137 @fix:none
  Scenario: the statement form of the shadowed builder keeps only its plain report
    Given the same build with the shadowed `op` written as a statement of a block body
    When no-floating-op runs
    Then it reports `floatingOp` on that statement, as before (#796), and nothing on `use(9)`

  @DL-137 @typed @fix:none
  Scenario: no-orphan-promise judges every other dropped value on the value itself
    Given the mixed source: an op body with `ready && use(sub)`, `ready ? use(sub) : save(1)`, `(save(2), total)`, `ready && save(3)`, `ready && use(sub).then(done)`, `ready && core.run(sub, {})`, `ready ? use(sub) : save(4)` in a `forEach` callback, `ready && use(6)`, `ready && run(7)` and `ready && settle(8)` behind shadowing parameters, `ready && use(9)` under a shadowed builder and the plain statement `save(5)`
    When no-orphan-promise runs with type information
    Then it reports `orphanPromise` exactly ten times: on `save(1)`, `save(2)`, `save(3)`, `use(sub).then(done)`, `core.run(sub, {})`, `save(4)`, `use(6)`, `run(7)`, `use(9)` and `save(5)`
    And nothing on an op-context `use(sub)` or on `settle(8)`

  @DL-137 @fix:auto
  Scenario: no-floating-op claims exactly the values that no-orphan-promise leaves out
    Given the same mixed source
    When no-floating-op runs
    Then it reports `floatingCall` exactly three times: on the `use(sub)` of `ready && use(sub)`, of the first branch of the ternary and of the `forEach` callback
    And the first two get `await`, the third has no fix
    And nothing is reported on `use(6)`, `run(7)`, `settle(8)` or `use(9)`

Unit tests are generated from this BDD description.
*/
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

/** A source that starts with the shared declarations. */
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
        // The report in the `forEach` callback has no fix, so it stays after the pass.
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
