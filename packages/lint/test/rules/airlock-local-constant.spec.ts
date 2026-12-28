import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noInstantNetworkRetryRule } from '../../src/rules/no-instant-network-retry.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';
import { noPromiseAllInOpRule } from '../../src/rules/no-promise-all-in-op.ts';
import { noRawLibraryCallRule } from '../../src/rules/no-raw-library-call.ts';
import { noSignalSwallowRule } from '../../src/rules/no-signal-swallow.ts';
import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

runRuleCases(
  'unwrap-at-edges',
  unwrapAtEdgesRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ALC-01] unwrap-at-edges reports an unwrap in the callback of a function-local airlock constant',
        code: lines(
          "import { airlock, unwrap } from '@better-effect/core';",
          "declare const ledger: { readonly last: { kind: 'ok'; value: number } };",
          'export const lastValue = () => {',
          "  const guard = airlock({ classify: () => 'defect' });",
          '  return guard(async () => {',
          '    return ((r) => unwrap(r))(ledger.last);',
          '  });',
          '};',
        ),
        filename: 'src/clients/payments.ts',
        errors: [reportAt('unwrapInAirlock', 6, 20, { door: 'airlock' })],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-promise-all-in-op',
  noPromiseAllInOpRule,
  {
    valid: [
      {
        name: '[ALC-02] no-promise-all-in-op leaves Promise.all in a function-local airlock callback alone',
        code: lines(
          "import { airlock, op } from '@better-effect/core';",
          'declare function classify(e: unknown): never;',
          'declare function loadA(signal: AbortSignal): Promise<number>;',
          'declare function loadB(signal: AbortSignal): Promise<number>;',
          'export const main = op()(async () => {',
          '  const io = airlock({ classify });',
          '  return io(async (signal) => {',
          '    const [a, b] = await Promise.all([loadA(signal), loadB(signal)]);',
          '    return [a, b];',
          '  });',
          '});',
        ),
      },
    ],
    invalid: [
      {
        name: '[ALC-08] no-promise-all-in-op reports Promise.all in a shadowing non-airlock callback',
        code: lines(
          "import { airlock, op } from '@better-effect/core';",
          'declare function classify(e: unknown): never;',
          'declare function make(): (callback: () => Promise<unknown>) => Promise<unknown>;',
          'const a = op()(async () => 1);',
          'const b = op()(async () => 2);',
          'const io = airlock({ classify });',
          'export const main = op()(async ({ use }) => {',
          '  const io = make();',
          '  return await io(async () => {',
          '    return Promise.all([use(a), use(b)]);',
          '  });',
          '});',
        ),
        errors: [reportAt('promiseCombinator', 10, 12)],
        output: null,
      },
      {
        name: '[ALC-09] [regression] no-promise-all-in-op treats a function-local let airlock binding as ordinary work',
        code: lines(
          "import { airlock, op } from '@better-effect/core';",
          'declare function classify(e: unknown): never;',
          'const a = op()(async () => 1);',
          'const b = op()(async () => 2);',
          'export const main = op()(async ({ use }) => {',
          '  let io = airlock({ classify });',
          '  return await io(async () => {',
          '    return Promise.all([use(a), use(b)]);',
          '  });',
          '});',
        ),
        errors: [reportAt('promiseCombinator', 8, 12)],
        output: null,
      },
      {
        name: '[ALC-10] no-promise-all-in-op treats a top-level let airlock binding as ordinary work',
        code: lines(
          "import { airlock, op } from '@better-effect/core';",
          'declare function classify(e: unknown): never;',
          'const a = op()(async () => 1);',
          'const b = op()(async () => 2);',
          'let io = airlock({ classify });',
          'export const main = op()(async ({ use }) => {',
          '  return await io(async () => {',
          '    return Promise.all([use(a), use(b)]);',
          '  });',
          '});',
        ),
        errors: [reportAt('promiseCombinator', 8, 12)],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'no-orphan-promise (typed)',
  noOrphanPromiseRule,
  {
    valid: [
      {
        name: '[ALC-03] no-orphan-promise leaves a promise in a function-local airlock callback alone',
        code: lines(
          "import { airlock, op } from '@better-effect/core';",
          'declare function classify(e: unknown): never;',
          'declare function save(value: number): Promise<void>;',
          'export const main = op()(async () => {',
          '  const io = airlock({ classify });',
          '  return io(async () => {',
          '    void save(1);',
          '    return 1;',
          '  });',
          '});',
        ),
      },
    ],
    invalid: [],
  },
  { hosts: ['eslint'], typed: true },
);

runRuleCases(
  'no-signal-swallow',
  noSignalSwallowRule,
  {
    valid: [
      {
        name: '[ALC-07] no-signal-swallow leaves a callback of a shadowing non-airlock constant alone',
        code: lines(
          "import { airlock } from '@better-effect/core';",
          'declare function classify(e: unknown): never;',
          'declare function make(): (callback: (signal: AbortSignal) => Promise<unknown>) => Promise<unknown>;',
          'declare function log(e: unknown): void;',
          'const io = airlock({ classify });',
          'export const loadPage = () => {',
          '  const io = make();',
          '  return io(async (signal) => {',
          '    try {',
          "      return await fetch('https://example.test', { signal });",
          '    } catch (e) {',
          '      log(e);',
          '      return null;',
          '    }',
          '  });',
          '};',
        ),
      },
    ],
    invalid: [
      {
        name: '[ALC-04] no-signal-swallow reports a swallowed abort in a function-local airlock callback',
        code: lines(
          "import { airlock } from '@better-effect/core';",
          'declare function classify(e: unknown): never;',
          'declare function log(e: unknown): void;',
          'export const loadPage = () => {',
          '  const io = airlock({ classify });',
          '  return io(async (signal) => {',
          '    try {',
          "      return await fetch('https://example.test', { signal });",
          '    } catch (e) {',
          '      log(e);',
          '      return null;',
          '    }',
          '  });',
          '};',
        ),
        errors: [
          suggest(reportAt('abortSwallowed', 9, 7), [
            {
              messageId: 'rethrowAbort',
              output: lines(
                "import { airlock } from '@better-effect/core';",
                'declare function classify(e: unknown): never;',
                'declare function log(e: unknown): void;',
                'export const loadPage = () => {',
                '  const io = airlock({ classify });',
                '  return io(async (signal) => {',
                '    try {',
                "      return await fetch('https://example.test', { signal });",
                '    } catch (e) {',
                '      if (signal.aborted) throw e;',
                '      log(e);',
                '      return null;',
                '    }',
                '  });',
                '};',
              ),
            },
          ]),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-instant-network-retry',
  noInstantNetworkRetryRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ALC-05] no-instant-network-retry reports a retry of a function-local airlock constant',
        code: lines(
          "import { airlock, retry } from '@better-effect/core';",
          'declare function classify(e: unknown): never;',
          'declare function query(signal: AbortSignal): Promise<number>;',
          'export const retryQuery = () => {',
          '  const pg = airlock({ classify });',
          '  const r = retry(pg((signal) => query(signal)));',
          '  return r;',
          '};',
        ),
        errors: [reportAt('instantNetworkRetry', 6, 13)],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-raw-library-call',
  noRawLibraryCallRule,
  {
    valid: [
      {
        name: '[ALC-06] no-raw-library-call allows a third-party call in a function-local airlock callback',
        code: lines(
          "import { airlock, op } from '@better-effect/core';",
          "import { client } from '@aws-sdk/client-dynamodb';",
          'declare function classify(e: unknown): never;',
          'declare function toAwsError(e: unknown): never;',
          'declare const cmd: unknown;',
          'export const main = op()(async ({ use }) => {',
          '  const dynamo = airlock({ classify: toAwsError });',
          '  return await use(dynamo((signal) => client.send(cmd, { abortSignal: signal })));',
          '});',
        ),
      },
    ],
    invalid: [],
  },
  { hosts: ['eslint', 'oxlint'] },
);
