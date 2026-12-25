import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { kernelBoundaryRule } from '../../src/rules/kernel-boundary.ts';
import { noCatchAllInOpRule } from '../../src/rules/no-catch-all-in-op.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { eslintMessages } from '../support/options.ts';

const SAMPLE_FILE = 'src/memo.ts';
const OP = "import { op } from '@better-effect/core';";
const STOP = 'export const stop = new AbortController();';
const LOAD = 'declare function load(): Promise<number>;';

function source(...lines: readonly string[]): string {
  return lines.join('\n');
}

function accepted(name: string, code: string, filename: string = SAMPLE_FILE): ValidCase {
  return { name, code, filename };
}

function reported(
  name: string,
  code: string,
  errors: readonly ExpectedReport[],
  filename: string = SAMPLE_FILE,
): InvalidCase {
  return { name, code, errors, filename };
}

function controller(line: number, column: number): ExpectedReport {
  return reportAt('cancellationController', line, column, { name: 'new AbortController()' });
}

function graph(line: number, column: number, name: string): ExpectedReport {
  return reportAt('cancellationGraph', line, column, { name });
}

function scheduler(line: number, column: number, name: string): ExpectedReport {
  return reportAt('hostScheduler', line, column, { name });
}

function timeoutGraph(line: number, column: number, name: string): ExpectedReport {
  return reportAt('cancellationTimeout', line, column, { name });
}

function yielded(line: number, column: number, name: string): ExpectedReport {
  return reportAt('hostYield', line, column, { name });
}

function rejection(line: number, column: number, name: 'catch' | 'then'): ExpectedReport {
  return reportAt('promiseCatch', line, column, { name });
}

const IN_OP: readonly (readonly [string, string, string])[] = [
  [
    'a throw that no-throw-in-op reports',
    source(OP, 'export const read = op()(async () => {', "  throw new Error('x');", '});'),
    'h/no-throw-in-op',
  ],
  [
    'a catch clause that no-catch-all-in-op reports',
    source(
      OP,
      'export const read = op()(async ({ fail }) => {',
      '  try {',
      '    return 1;',
      '  } catch (error) {',
      '    return fail(error);',
      '  }',
      '});',
    ),
    'h/no-catch-all-in-op',
  ],
  [
    'a catch call that no-catch-all-in-op reports',
    source(
      OP,
      LOAD,
      'export const read = op()(async ({ fail }) => {',
      '  return await load().catch((error) => fail(error));',
      '});',
    ),
    'h/no-catch-all-in-op',
  ],
];

const valid: ValidCase[] = [
  accepted(
    '[KB-05] type positions, feature tests, own names and other members are not reads',
    source(
      'export type Handle = ReturnType<typeof setTimeout>;',
      'export let shape: AbortSignal | AbortController | undefined;',
      "export const has = typeof setImmediate === 'function';",
      'export const also = typeof globalThis.setTimeout;',
      'export const options = { setTimeout: 1 };',
      'export function wait(setTimeout: () => void): void { setTimeout(); }',
      'export const give = (ctx: { scheduler: { yield(): void } }) => ctx.scheduler.yield();',
      'export const made = (value: unknown) => value instanceof AbortController;',
      'export const done = AbortSignal.abort;',
      'export const env = process.env;',
    ),
  ),
  ...IN_OP.map(([what, code]) => accepted(`[KB-07] no second finding for ${what}`, code)),
  accepted(
    '[KB-10] module state is left to the module state rule',
    source('export let count = 0;', 'export const cache = new Map<string, number>();'),
  ),
  accepted(
    '[KB-16] a target that is only written or removed is not a read',
    source(
      'declare const fake: never;',
      'declare const list: never[];',
      'globalThis.setTimeout = fake;',
      'setInterval = fake;',
      'delete globalThis.setImmediate;',
      'scheduler.yield = fake;',
      'AbortSignal.any = fake;',
      '[globalThis.queueMicrotask] = list;',
    ),
  ),
  accepted(
    '[KB-18] a missing or inert handler installs no rejection handler',
    source(
      'declare const pending: Promise<void>;',
      'declare function run(): void;',
      'void pending.catch();',
      'void pending.catch(null);',
      'void pending.catch(undefined);',
      'void pending.catch(undefined as never);',
      'void pending.then(run, undefined);',
      'void pending.then(run, void 0);',
    ),
  ),
  accepted(
    '[KB-21] the built-in undefined read through a global holder installs no handler',
    source(
      'declare const pending: Promise<void>;',
      'declare function run(): void;',
      'void pending.then(run, globalThis.undefined);',
      'void pending.catch(self.undefined);',
      "void pending.catch(globalThis['undefined']);",
      'void pending.catch(globalThis.undefined as never);',
    ),
  ),
];

const invalid: InvalidCase[] = [
  reported(
    '[KB-01] a new AbortController, bare or through globalThis, builds the cancellation graph',
    source(STOP, 'export const other = new globalThis.AbortController();'),
    [controller(1, 21), controller(2, 22)],
  ),
  reported(
    '[KB-02] reading AbortSignal.any builds the cancellation graph and AbortSignal.timeout is bounded by timeout',
    source(
      'export const first = (list: AbortSignal[]) => AbortSignal.any(list);',
      'export const later = () => AbortSignal.timeout(5);',
      'export const own = () => self.AbortSignal.timeout(5);',
    ),
    [
      graph(1, 47, 'AbortSignal.any'),
      timeoutGraph(2, 28, 'AbortSignal.timeout'),
      timeoutGraph(3, 26, 'AbortSignal.timeout'),
    ],
  ),
  reported(
    '[KB-03] every value read of a host scheduler global is reported',
    source(
      'export const soon = () => setTimeout(() => 1, 5);',
      'export const every = setInterval;',
      'export const next = () => globalThis.setImmediate(() => 1);',
      'queueMicrotask(() => 1);',
      'export const give = () => scheduler.yield();',
      'export const tick = () => process.nextTick(() => 1);',
    ),
    [
      scheduler(1, 27, 'setTimeout'),
      scheduler(2, 22, 'setInterval'),
      yielded(3, 27, 'setImmediate'),
      yielded(4, 1, 'queueMicrotask'),
      yielded(5, 27, 'scheduler.yield'),
      yielded(6, 27, 'process.nextTick'),
    ],
  ),
  reported(
    '[KB-04] a value import of a timer module is reported and a type import is not',
    source(
      "import { setTimeout as sleep } from 'node:timers/promises';",
      "import type { Immediate } from 'node:timers';",
      "import * as timers from 'timers';",
      'export { sleep, timers };',
      'export type Handle = Immediate;',
    ),
    [scheduler(1, 1, 'node:timers/promises'), scheduler(3, 1, 'timers')],
  ),
  reported(
    '[KB-06] a catch clause and a rejection handler are reported, a throw, finally and then are not',
    source(
      'declare function load(): void;',
      'declare const pending: Promise<void>;',
      'export function read(): void {',
      '  try { load(); } catch { return; }',
      '  try { load(); } finally { load(); }',
      "  throw new Error('x');",
      '}',
      'void pending.catch(load);',
      'void pending.then(load, load);',
      'void pending.then(load);',
      'void pending.finally(load);',
    ),
    [reportAt('rawCatchSync', 4, 19), rejection(8, 14, 'catch'), rejection(9, 14, 'then')],
  ),
  reported(
    '[KB-09] a rethrow in an op body keeps the catch finding, and no-raw-throw reports the throw',
    source(
      OP,
      'export const read = op()(async () => {',
      '  try {',
      '    return 1;',
      '  } catch (error) {',
      '    throw error;',
      '  }',
      '});',
    ),
    [reportAt('rawCatchSync', 5, 5)],
  ),
  reported(
    '[KB-09] a swallowing catch clause without a binding in an op body is reported',
    source(
      OP,
      'export const read = op()(async () => {',
      '  try {',
      '    return 1;',
      '  } catch {',
      '    return 0;',
      '  }',
      '});',
    ),
    [reportAt('rawCatchSync', 5, 5)],
  ),
  reported(
    '[KB-11] the rule itself does not exempt the kernel folder',
    STOP,
    [controller(1, 21)],
    'packages/kernel/src/x.ts',
  ),
  reported('[KB-13] a test file is not exempt', STOP, [controller(1, 21)], 'test/memo.spec.ts'),
  reported(
    '[KB-17] a compound assignment and a plain read of a scheduler global are reads',
    source(
      'declare const fake: never;',
      'globalThis.setTimeout ??= fake;',
      'export const real = globalThis.setImmediate;',
    ),
    [scheduler(2, 1, 'setTimeout'), yielded(3, 21, 'setImmediate')],
  ),
  reported(
    '[KB-23] each location of one file gets the message that fits its fix',
    source(
      'export const own = new AbortController();',
      'export const joined = (list: AbortSignal[]) => AbortSignal.any(list);',
      'export const bounded = () => AbortSignal.timeout(5);',
      'export const wait = () => scheduler.wait(5);',
      'export const give = () => scheduler.yield();',
    ),
    [
      controller(1, 20),
      graph(2, 48, 'AbortSignal.any'),
      timeoutGraph(3, 30, 'AbortSignal.timeout'),
      scheduler(4, 27, 'scheduler.wait'),
      yielded(5, 27, 'scheduler.yield'),
    ],
  ),
  reported(
    '[KB-24] [regression] the other timer modules and their promise forms are reported as a host scheduler',
    source(
      "import { setInterval } from 'node:timers';",
      "import { scheduler } from 'timers/promises';",
      'export { setInterval, scheduler };',
    ),
    [scheduler(1, 1, 'node:timers'), scheduler(2, 1, 'timers/promises')],
  ),
  reported(
    '[KB-19] a rejection handler in a border folder is reported',
    source(LOAD, 'export const read = () => load().catch(() => 0);'),
    [rejection(2, 34, 'catch')],
    'src/airlocks/load.ts',
  ),
  reported(
    '[KB-20] a parameter named undefined is a rejection handler',
    source(
      'export function read(undefined: () => void, run: () => void, pending: Promise<void>): void {',
      '  void pending.catch(undefined);',
      '  void pending.then(run, undefined);',
      '}',
    ),
    [rejection(2, 16, 'catch'), rejection(3, 16, 'then')],
  ),
  reported(
    '[KB-22] the undefined property of a holder bound by the source is a rejection handler',
    source(
      'declare const pending: Promise<void>;',
      'declare function run(): void;',
      'const holder = { undefined: run };',
      'void pending.then(run, holder.undefined);',
      'export function read(globalThis: { undefined: () => void }, later: Promise<void>): void {',
      '  void later.catch(globalThis.undefined);',
      '}',
    ),
    [rejection(4, 14, 'then'), rejection(6, 14, 'catch')],
  ),
];

runRuleCases(
  'kernel-boundary',
  kernelBoundaryRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

const TYPESCRIPT: Linter.LanguageOptions = { parser: tseslint.parser };

function boundaryMessages(code: string, filename: string): readonly Linter.LintMessage[] {
  return eslintMessages({ 'kernel-boundary': kernelBoundaryRule }, code, filename, TYPESCRIPT);
}

function isRuleTable(value: unknown): value is Record<string, Rule.RuleModule> {
  return typeof value === 'object' && value !== null;
}

function messagesUnderKernelOverride(filename: string): readonly Linter.LintMessage[] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-kernel-boundary' },
    rules: { 'kernel-boundary': kernelBoundaryRule },
  });
  const loaded: unknown = plugin.rules;
  const rules = isRuleTable(loaded) ? loaded : {};
  return new Linter().verify(
    STOP,
    [
      {
        files: ['**/*.ts'],
        languageOptions: TYPESCRIPT,
        plugins: { be: { rules } },
        rules: { 'be/kernel-boundary': 'error' },
      },
      { files: ['packages/kernel/**'], rules: { 'be/kernel-boundary': 'off' } },
    ],
    filename,
  );
}

describe('kernel-boundary in an ESLint configuration', () => {
  for (const [what, code, ruleId] of IN_OP) {
    it(`[KB-08] ${what} gets exactly one message from the three rules together`, () => {
      const messages = eslintMessages(
        {
          'kernel-boundary': kernelBoundaryRule,
          'no-throw-in-op': noThrowInOpRule,
          'no-catch-all-in-op': noCatchAllInOpRule,
        },
        code,
        SAMPLE_FILE,
        TYPESCRIPT,
      );

      expect(messages.map((message) => message.ruleId)).toStrictEqual([ruleId]);
    });
  }

  it('[KB-12] a files override switches the rule off for the kernel folder only', () => {
    expect(messagesUnderKernelOverride('packages/kernel/src/x.ts')).toStrictEqual([]);
    expect(
      messagesUnderKernelOverride('packages/kernel-tools/src/x.ts').map(
        (message) => message.messageId,
      ),
    ).toStrictEqual(['cancellationController']);
  });

  it('[KB-14] ambient declarations in a declaration file are not reported', () => {
    const declarations = source(
      'export declare const stop: AbortController;',
      'export declare function wait(handle: ReturnType<typeof setTimeout>): void;',
      'export declare class Failure extends Error {}',
    );

    expect(boundaryMessages(declarations, 'src/api.d.ts')).toStrictEqual([]);
  });

  it('[KB-15] [regression] a file that does not parse gets only the parse error', () => {
    const messages = boundaryMessages('export const = ;', 'src/broken.ts');

    expect(messages.map(({ fatal, ruleId }) => ({ fatal, ruleId }))).toStrictEqual([
      { fatal: true, ruleId: null },
    ]);
  });
});
