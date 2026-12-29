import { runRuleCases } from './harness.ts';
import type { InvalidCase } from './harness.ts';
import { reportAt } from './support/cases.ts';
import type { ExpectedReport } from './support/cases.ts';
import { forwardSignalRule } from '../src/rules/forward-signal.ts';
import { noAmbientClockRule } from '../src/rules/no-ambient-clock.ts';
import { noAmbientDepsRule } from '../src/rules/no-ambient-deps.ts';
import { noDetachedWorkRule } from '../src/rules/no-detached-work.ts';
import { noGenericErrorRule } from '../src/rules/no-generic-error.ts';
import { noOrphanPromiseRule } from '../src/rules/no-orphan-promise.ts';
import { noPlatformDuplicateRule } from '../src/rules/no-platform-duplicate.ts';
import { noPromiseAllInOpRule } from '../src/rules/no-promise-all-in-op.ts';
import { noThrowingParseRule } from '../src/rules/no-throwing-parse.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const CORE = "import { op } from '@better-effect/core';";
const HOSTS = { hosts: ['eslint', 'oxlint'] } as const;

const withoutSuggestion = (base: ExpectedReport): ExpectedReport => ({
  ...base,
  suggestions: [],
});

runRuleCases(
  'forward-signal',
  forwardSignalRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETN-01] [regression] abortControllerInEffect: forward-signal reports a controller signal that is not linked to the op signal',
        code: lines(
          CORE,
          'export const load = (url: string) =>',
          "  op('load')(async (ctx) => {",
          '    const controller = new AbortController();',
          '    return fetch(url, { signal: controller.signal });',
          '  });',
        ),
        errors: [
          reportAt('unlinkedControllerSignal', 5, 33, {
            controller: 'controller',
            run: 'ctx.signal',
          }),
        ],
        output: lines(
          CORE,
          'export const load = (url: string) =>',
          "  op('load')(async (ctx) => {",
          '    const controller = new AbortController();',
          '    return fetch(url, { signal: AbortSignal.any([ctx.signal, controller.signal]) });',
          '  });',
        ),
      },
    ],
  },
  HOSTS,
);

runRuleCases(
  'no-generic-error',
  noGenericErrorRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETN-02] [regression] extendsNativeError: no-generic-error reports a class that extends Error',
        code: 'export class Failed extends Error {}',
        filename: 'src/sample.ts',
        errors: [reportAt('platformErrorSubclass', 1, 8, { name: 'Failed', base: 'Error' })],
        output: null,
      },
    ],
  },
  HOSTS,
);

runRuleCases(
  'no-ambient-deps',
  noAmbientDepsRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETN-03] [regression] globalConsoleInEffect: no-ambient-deps reports console in an op body',
        code: lines(
          CORE,
          'export const say = op()(async ({ deps }) => {',
          '  console.log(deps.name);',
          '});',
        ),
        errors: [reportAt('ambientDep', 3, 3, { name: 'console' })],
        output: null,
      },
      {
        name: '[ETN-10] [regression] processEnvInEffect: no-ambient-deps reports process.env in an op body',
        code: lines(
          CORE,
          'export const key = op()(async () => {',
          '  const value = 1;',
          "  return process.env['API_KEY'] ?? value;",
          '});',
        ),
        errors: [reportAt('ambientDep', 4, 10, { name: 'process' })],
        output: null,
      },
    ],
  },
  HOSTS,
);

const CLOCK_HEAD = [
  CORE,
  'declare function flush(): void;',
  'declare function save(value: unknown): unknown;',
];

const clockCase = (
  name: string,
  body: readonly string[],
  errors: readonly ExpectedReport[],
): InvalidCase => ({
  name,
  code: lines(...CLOCK_HEAD, ...body),
  errors,
  output: null,
});

const clockAt = (line: number, column: number, messageId = 'ambientClock'): ExpectedReport =>
  reportAt(messageId, CLOCK_HEAD.length + line, column);

runRuleCases(
  'no-ambient-clock',
  noAmbientClockRule,
  {
    valid: [],
    invalid: [
      clockCase(
        '[ETN-04] [regression] globalDateInEffect: no-ambient-clock reports Date.now() and new Date() in an op body',
        [
          'export const stamp = op()(async () => {',
          '  const a = Date.now();',
          '  const b = new Date();',
          '  return save([a, b]);',
          '});',
        ],
        [clockAt(2, 13), clockAt(3, 13)],
      ),
      clockCase(
        '[ETN-05] globalRandomInEffect: no-ambient-clock reports Math.random() in an op body',
        ['export const jitter = op()(async () => {', '  return Math.random() * 100;', '});'],
        [clockAt(2, 10, 'ambientRandom')],
      ),
      clockCase(
        '[ETN-06] globalTimersInEffect: no-ambient-clock reports setTimeout in an op body',
        ['export const later = op()(async () => {', '  return setTimeout(flush, 5);', '});'],
        [clockAt(2, 10, 'ambientTimer')],
      ),
      clockCase(
        '[ETN-14] cryptoRandomUUIDInEffect: no-ambient-clock reports crypto.randomUUID() in an op body',
        ['export const make = op()(async () => {', '  return crypto.randomUUID();', '});'],
        [{ ...clockAt(2, 10), messageId: 'ambientUUID' }],
      ),
    ],
  },
  HOSTS,
);

runRuleCases(
  'no-detached-work',
  noDetachedWorkRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETN-07] [regression] globalTimersInEffect: no-detached-work reports a timer callback that starts a run',
        code: lines(
          "import { op, run } from '@better-effect/core';",
          'const job = op()(async () => 1);',
          'setTimeout(() => run(job, {}), 0);',
        ),
        errors: [withoutSuggestion(reportAt('detachedWork', 3, 18))],
        output: null,
      },
    ],
  },
  HOSTS,
);

runRuleCases(
  'no-orphan-promise (typed)',
  noOrphanPromiseRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETN-08] [regression] newPromise: no-orphan-promise reports a dropped new Promise in an op body (typed)',
        code: lines(
          CORE,
          'export const main = op()(async () => {',
          '  new Promise<void>((resolve) => resolve());',
          '});',
        ),
        errors: [withoutSuggestion(reportAt('orphanPromise', 3, 3))],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'], typed: true },
);

runRuleCases(
  'no-platform-duplicate',
  noPlatformDuplicateRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETN-09] [regression] preferEffectRecord: no-platform-duplicate reports lodash cloneDeep',
        code: lines(
          "import { cloneDeep } from 'lodash';",
          'export const copy = (x: { a: number }) => cloneDeep(x);',
        ),
        errors: [
          reportAt('platformDuplicate', 2, 43, {
            name: 'cloneDeep',
            module: 'lodash',
            platform: 'structuredClone',
          }),
        ],
        output: 'export const copy = (x: { a: number }) => structuredClone(x);',
      },
    ],
  },
  HOSTS,
);

const promiseCase = (
  name: string,
  calls: readonly string[],
  hits: readonly (readonly [line: number, column: number])[],
): InvalidCase => ({
  name,
  code: lines(
    CORE,
    'declare const a: () => Promise<number>;',
    'declare const b: () => Promise<number>;',
    'export const main = op()(async () => {',
    ...calls,
    '});',
  ),
  errors: hits.map(([line, column]) =>
    withoutSuggestion(reportAt('promiseCombinator', line, column)),
  ),
  output: null,
});

runRuleCases(
  'no-promise-all-in-op',
  noPromiseAllInOpRule,
  {
    valid: [],
    invalid: [
      promiseCase(
        '[ETN-11] [regression] promiseAllInEffect: no-promise-all-in-op reports Promise.all in an op body',
        ['  return Promise.all([a(), b()]);'],
        [[5, 10]],
      ),
      promiseCase(
        '[ETN-12] [regression] promiseRaceInEffect: no-promise-all-in-op reports Promise.race and Promise.any in an op body',
        [
          '  const first = await Promise.race([a(), b()]);',
          '  const any = await Promise.any([a(), b()]);',
          '  return [first, any];',
        ],
        [
          [5, 23],
          [6, 21],
        ],
      ),
    ],
  },
  HOSTS,
);

runRuleCases(
  'no-throwing-parse',
  noThrowingParseRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETN-13] [regression] schemaSync: no-throwing-parse reports valibot v.parse in an op body',
        code: lines(
          "import * as v from 'valibot';",
          CORE,
          'declare const User: v.GenericSchema<{ id: number }>;',
          'declare const body: unknown;',
          'export const read = op()(async () => {',
          '  return v.parse(User, body);',
          '});',
        ),
        errors: [reportAt('throwingParse', 6, 10)],
        output: null,
      },
    ],
  },
  HOSTS,
);
