import { kernelBoundaryRule } from '../../src/rules/kernel-boundary.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';

const SAMPLE_FILE = 'src/waiter.ts';
const PENDING = 'declare const pending: Promise<void>;';
const RUN = 'declare function run(): void;';
const STOP = 'declare function stop(): void;';

function source(...lines: readonly string[]): string {
  return lines.join('\n');
}

function chained(line: number): ExpectedReport {
  return reportAt('promiseThen', line, 14, { name: 'then' });
}

function listener(line: number, column: number): ExpectedReport {
  return reportAt('abortListener', line, column, { name: 'addEventListener' });
}

function made(line: number, column: number): ExpectedReport {
  return reportAt('promiseConstructor', line, column, { name: 'new Promise()' });
}

const valid: ValidCase[] = [
  {
    name: '[KB-25] [regression] a then or finally call without a callback is not reported',
    filename: SAMPLE_FILE,
    code: source(
      PENDING,
      'void pending.then();',
      'void pending.finally();',
      'void pending.then(undefined, undefined);',
      'void pending.finally(undefined);',
    ),
  },
  {
    name: '[KB-26] [regression] withResolvers, the statics, a type and an own Promise are not reported',
    filename: SAMPLE_FILE,
    code: source(
      'declare const value: unknown;',
      'export const parts = Promise.withResolvers<void>();',
      'export const all = Promise.all([]);',
      'export const done = Promise.resolve(1);',
      'export type Later = Promise<number>;',
      'export const isPromise = value instanceof Promise;',
      'export function own(Promise: new (run: () => void) => unknown): unknown {',
      '  return new Promise(() => {});',
      '}',
    ),
  },
  {
    name: '[KB-27] [regression] a listener of another event and a removed listener are not reported',
    filename: SAMPLE_FILE,
    code: source(
      'declare const target: EventTarget;',
      STOP,
      "target.addEventListener('message', stop);",
      "target.removeEventListener('abort', stop);",
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[KB-28] new Promise, bare or through globalThis, is reported @DL-191',
    filename: SAMPLE_FILE,
    code: source(
      'export const first = new Promise<void>((resolve) => { resolve(); });',
      'export const second = new globalThis.Promise<void>((resolve) => { resolve(); });',
    ),
    errors: [made(1, 22), made(2, 23)],
  },
  {
    name: '[KB-29] then with a callback and no rejection handler is reported',
    filename: SAMPLE_FILE,
    code: source(
      PENDING,
      RUN,
      'void pending.then(run);',
      'void pending.then(run, undefined);',
      'void pending.then(run, void 0);',
      'void pending.then(run, globalThis.undefined);',
      'void pending.then(run, self!.undefined);',
    ),
    errors: [chained(3), chained(4), chained(5), chained(6), chained(7)],
  },
  {
    name: '[KB-30] finally with a callback is reported',
    filename: SAMPLE_FILE,
    code: source(PENDING, RUN, 'void pending.finally(run);'),
    errors: [reportAt('promiseFinally', 3, 14, { name: 'finally' })],
  },
  {
    name: '[KB-31] a listener of the abort event is reported',
    filename: SAMPLE_FILE,
    code: source(
      'declare const signal: AbortSignal;',
      'declare const maybe: AbortSignal | undefined;',
      STOP,
      "signal.addEventListener('abort', stop);",
      "maybe?.addEventListener('abort', stop, { once: true });",
      "signal.addEventListener('abort' as const, stop);",
    ),
    errors: [listener(4, 8), listener(5, 8), listener(6, 8)],
  },
  {
    name: '[KB-32] the hand-rolled waiter of a spec gets one report for each raw form (#1012)',
    filename: 'test/recover.spec.ts',
    code: source(
      'export function untilAbort(signal: AbortSignal): Promise<void> {',
      '  return new Promise<void>((resolve) => {',
      "    signal.addEventListener('abort', () => { resolve(); }, { once: true });",
      '  });',
      '}',
    ),
    errors: [made(2, 10), listener(3, 12)],
  },
  {
    name: '[KB-33] typeof still evaluates a Promise constructor @DL-191',
    filename: SAMPLE_FILE,
    code: source(
      'typeof Promise;',
      'typeof new Promise<void>(() => {});',
      'typeof new globalThis.Promise<void>(() => {});',
    ),
    errors: [made(2, 8), made(3, 8)],
  },
];

runRuleCases(
  'kernel-boundary',
  kernelBoundaryRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
