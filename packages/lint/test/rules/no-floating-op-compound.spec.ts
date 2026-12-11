import { reportAt } from '../support/cases.ts';
import { compoundSource as source } from '../support/floating-op-compound-source.ts';
import { runRuleCases } from '../harness.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';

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
  '  ready && run(job, {}).then(done);',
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
  '  ready && await core.run(sub, {});',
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
      {
        name: '[no-floating-op] the statement form of the shadowed builder is claimed nowhere',
        code: SHADOWED_BUILDER_STATEMENT,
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
        name: '[no-floating-op] no-floating-op claims exactly the values that no-orphan-promise leaves out',
        code: MIXED_SOURCE,
        errors: [
          reportAt('floatingCall', 13, 12),
          reportAt('floatingCall', 14, 11),
          reportAt('floatingCall', 18, 12),
          reportAt('floatingChain', 17, 12),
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
