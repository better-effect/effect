import { describe, expect, it } from '@rstest/core';
import { messagesOf } from '../../src/catalogue.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';
import { runRuleCases } from '../harness.ts';
import { reportAt, reportWithSuggestions } from '../support/cases.ts';
import { compoundSource as source } from '../support/floating-op-compound-source.ts';

const orphan = (line: number, column: number) => ({
  ...reportWithSuggestions('orphanPromise', []),
  line,
  column,
});

const CHAIN_STATEMENTS = source(
  "export const main = op('chains')(async ({ use }) => {",
  '  use(sub).then(done);',
  '  use(sub).catch(done);',
  '  use(sub).finally(cleanup);',
  '  use(sub).then(done).catch(done);',
  '  void use(sub).catch(done);',
  "  use(sub)['catch'](done);",
  '  (use(sub)).then(done);',
  '});',
  "export const context = op('context')(async (ctx) => {",
  '  ctx.use(sub).then(done);',
  '});',
  'declare function cleanup(): void;',
);

const COMPOUND_CHAIN = source(
  "export const main = op('compound')(async ({ use }) => {",
  '  ready && use(sub).then(done);',
  '  ready ? use(sub).catch(done) : use(sub);',
  '});',
);

const COMPOUND_CHAIN_FIXED = source(
  "export const main = op('compound')(async ({ use }) => {",
  '  ready && use(sub).then(done);',
  '  ready ? use(sub).catch(done) : await use(sub);',
  '});',
);

const OTHER_VALUES = source(
  "import type { OpContext } from '@better-effect/core';",
  "declare const other: OpContext<never, {}>['use'];",
  'declare const method: string;',
  'declare const holder: { use: (value: number) => Promise<void> };',
  "export const main = op('controls')(async ({ use }) => {",
  '  await use(sub).then(done);',
  '  const pending = use(sub).then(done);',
  '  run(job, {}).then(done);',
  '  use(sub).valueOf();',
  '  use(sub)[method](done);',
  '  holder.use(1).then(done);',
  '  const wrap = (use: (value: number) => Promise<number>): void => {',
  '    use(1).then(done);',
  '  };',
  '  return use(sub).catch(done);',
  '});',
  "export const reassigned = op('reassigned')(async ({ use }) => {",
  '  use = other;',
  '  use(sub).then(done);',
  '});',
  "export const replaced = op('replaced')(async (ctx) => {",
  '  ctx.use = other;',
  '  ctx.use(sub).then(done);',
  '});',
);

const REASSIGNED_CHAIN = source(
  "import type { OpContext } from '@better-effect/core';",
  "declare const other: OpContext<never, {}>['use'];",
  "export const reassigned = op('reassigned')(async ({ use }) => {",
  '  use = other;',
  '  ready && use(sub).then(done);',
  '});',
);

runRuleCases(
  'no-floating-op chains',
  noFloatingOpRule,
  {
    valid: [
      {
        name: '[no-floating-op] [regression] awaited, returned, bound, foreign and reassigned chains stay unclaimed',
        code: OTHER_VALUES,
      },
      {
        name: '[no-floating-op] [regression] a reassigned context use is left unclaimed',
        code: REASSIGNED_CHAIN,
      },
    ],
    invalid: [
      {
        name: '[no-floating-op] each dropped use chain is reported on its statement without a fix',
        code: CHAIN_STATEMENTS,
        errors: [
          reportAt('floatingChain', 13, 3),
          reportAt('floatingChain', 14, 3),
          reportAt('floatingChain', 15, 3),
          reportAt('floatingChain', 16, 3),
          reportAt('floatingChain', 17, 3),
          reportAt('floatingChain', 18, 3),
          reportAt('floatingChain', 19, 3),
          reportAt('floatingChain', 22, 3),
        ],
        output: null,
      },
      {
        name: '[no-floating-op] compound values report each chain and keep the direct call fix',
        code: COMPOUND_CHAIN,
        errors: [
          reportAt('floatingChain', 13, 12),
          reportAt('floatingChain', 14, 11),
          reportAt('floatingCall', 14, 34),
        ],
        output: COMPOUND_CHAIN_FIXED,
        followUp: true,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-floating-op chains (typed)',
  noFloatingOpRule,
  {
    valid: [],
    invalid: [
      {
        name: '[no-floating-op] typed chains report once without a floating op report or a fix',
        code: CHAIN_STATEMENTS,
        errors: [
          reportAt('floatingChain', 13, 3),
          reportAt('floatingChain', 14, 3),
          reportAt('floatingChain', 15, 3),
          reportAt('floatingChain', 16, 3),
          reportAt('floatingChain', 17, 3),
          reportAt('floatingChain', 18, 3),
          reportAt('floatingChain', 19, 3),
          reportAt('floatingChain', 22, 3),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'], typed: true },
);

runRuleCases(
  'no-orphan-promise chains (typed)',
  noOrphanPromiseRule,
  {
    valid: [
      {
        name: '[no-orphan-promise] [regression] typed use chains belong to no-floating-op',
        code: CHAIN_STATEMENTS,
      },
      {
        name: '[no-orphan-promise] [regression] typed compound values stay with no-floating-op',
        code: COMPOUND_CHAIN,
      },
    ],
    invalid: [
      {
        name: '[no-orphan-promise] a reassigned use chain remains owned by this rule',
        code: REASSIGNED_CHAIN,
        errors: [orphan(16, 12)],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'], typed: true },
);

describe('no-floating-op chain text', () => {
  it('[no-floating-op] the chain remedy names a safe repair and keeps the direct-call text', () => {
    const texts = messagesOf('no-floating-op');
    expect(texts['floatingChain']).toBe(
      'A promise chain on the result of `use` is dropped, and its `.then`, `.catch` or `.finally` handler can swallow a defect. Fix: Await `use(<op>)` on its own and use its value after that; read a typed failure with `settle`, and let a defect reach the caller',
    );
    expect(texts['floatingCall']).toBe(
      'The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost. Fix: Put `await` in front of it',
    );
  });
});
