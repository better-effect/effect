import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noSignalSwallowRule } from '../../src/rules/no-signal-swallow.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: a catch that rethrows, checks the signal or checks for an abort error',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function log(e: unknown): void;',
      'export const rethrows = op()(async ({ use }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    log(e);',
      '    throw e;',
      '  }',
      '});',
      'export const checksFlag = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    if (signal.aborted) return 0;',
      '    log(e);',
      '  }',
      '});',
      'export const checksThrow = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    signal.throwIfAborted();',
      '    log(e);',
      '  }',
      '});',
      'export const checksName = op()(async ({ use }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      "    if (e instanceof Error && e.name === 'AbortError') throw e;",
      '    log(e);',
      '  }',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: a `.catch` handler that rethrows or checks the signal',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ signal }) => {',
      "  const a = await fetch('https://a.test', { signal }).catch((e) => {",
      '    log(e);',
      '    throw e;',
      '  });',
      "  const b = await fetch('https://b.test', { signal }).catch((e) => {",
      '    signal.throwIfAborted();',
      '    return null;',
      '  });',
      '  return [a, b];',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: the same swallowing code outside an op body or an airlock callback',
    code: lines(
      'declare function log(e: unknown): void;',
      'declare function use(x: unknown): Promise<number>;',
      'export async function plain(signal: AbortSignal): Promise<void> {',
      '  try {',
      '    await use(signal);',
      "    await fetch('https://example.test', { signal });",
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '}',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: an empty catch is left to core `no-empty`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  try {',
      '    await use(load);',
      '  } catch {}',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: a catch around calls that carry no abort',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function log(e: unknown): void;',
      'export const main = op()(async () => {',
      '  try {',
      "    return JSON.parse('{}');",
      '  } catch (e) {',
      '    log(e);',
      '    return null;',
      '  }',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: "[no-signal-swallow] valid: a `use` that is not the op context's, and a try without catch",
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { use } from 'react';",
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ signal }) => {',
      '  try {',
      "    await use(fetch('https://example.test'));",
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '  try {',
      "    await fetch('https://example.test', { signal });",
      '  } finally {',
      "    log('done');",
      '  }',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] idempotent: the code produced by a suggestion is clean',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function note(): void;',
      'const step = op()(async () => 2);',
      'export const main = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(step);',
      '  } catch (error) {',
      '    if (signal.aborted) throw error;',
      '    note();',
      '  }',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] a catch around `use` that only logs is reported and offered the rethrow',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 7, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const load = op()(async () => 1);',
            'declare function log(e: unknown): void;',
            'export const main = op()(async ({ use, signal }) => {',
            '  try {',
            '    await use(load);',
            '  } catch (e) {',
            '    if (signal.aborted) throw e;',
            '    log(e);',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] a catch without a parameter gets the parameter `error` with the suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function note(): void;',
      'export const main = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch {',
      '    note();',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 7, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const load = op()(async () => 1);',
            'declare function note(): void;',
            'export const main = op()(async ({ use, signal }) => {',
            '  try {',
            '    await use(load);',
            '  } catch (error) {',
            '    if (signal.aborted) throw error;',
            '    note();',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] a call that receives `{ signal }` counts, and the context identifier gives `ctx.signal`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function log(e: unknown): void;',
      'export const main = op()(async (ctx) => {',
      '  try {',
      "    await fetch('https://example.test', { signal: ctx.signal });",
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 6, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function log(e: unknown): void;',
            'export const main = op()(async (ctx) => {',
            '  try {',
            "    await fetch('https://example.test', { signal: ctx.signal });",
            '  } catch (e) {',
            '    if (ctx.signal.aborted) throw e;',
            '    log(e);',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] an airlock callback is judged with its signal parameter',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function classify(e: unknown): never;',
      'declare function log(e: unknown): void;',
      'export const loadPage = airlock({ classify })(async (signal) => {',
      '  try {',
      "    return await fetch('https://example.test', { signal });",
      '  } catch (e) {',
      '    log(e);',
      '    return null;',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 7, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { airlock } from '@better-effect/core';",
            'declare function classify(e: unknown): never;',
            'declare function log(e: unknown): void;',
            'export const loadPage = airlock({ classify })(async (signal) => {',
            '  try {',
            "    return await fetch('https://example.test', { signal });",
            '  } catch (e) {',
            '    if (signal.aborted) throw e;',
            '    log(e);',
            '    return null;',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] a one-line catch block gets the check inline after the brace',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ use, signal }) => {',
      '  try { await use(load); } catch (e) { log(e); }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 5, 28), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const load = op()(async () => 1);',
            'declare function log(e: unknown): void;',
            'export const main = op()(async ({ use, signal }) => {',
            '  try { await use(load); } catch (e) { if (signal.aborted) throw e; log(e); }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] `.catch(() => null)` on a call that receives the signal is reported without suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const main = op()(async ({ signal }) => {',
      "  const page = await fetch('https://example.test', { signal }).catch(() => null);",
      '  return page;',
      '});',
    ),
    errors: [suggest(reportAt('abortSwallowed', 3, 64), [])],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] `.catch(...)` on a `use` call that returns a fallback is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  const value = await use(load).catch(() => 0);',
      '  return value;',
      '});',
    ),
    errors: [suggest(reportAt('abortSwallowed', 4, 33), [])],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] exceptional: an op body without a signal binding is reported, no suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ use }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '});',
    ),
    errors: [suggest(reportAt('abortSwallowed', 7, 5), [])],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] exceptional: a throw inside a nested function does not count as a rethrow',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function later(f: () => void): void;',
      'export const main = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    later(() => {',
      '      throw e;',
      '    });',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 7, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const load = op()(async () => 1);',
            'declare function later(f: () => void): void;',
            'export const main = op()(async ({ use, signal }) => {',
            '  try {',
            '    await use(load);',
            '  } catch (e) {',
            '    if (signal.aborted) throw e;',
            '    later(() => {',
            '      throw e;',
            '    });',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function warn(e: unknown): void;',
      'const fetchOne = op()(async () => 3);',
      'export const main = op()(async ({ use, signal }) => {',
      '  try { await use(fetchOne); }',
      '  catch (err) { warn(err); }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 6, 3), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function warn(e: unknown): void;',
            'const fetchOne = op()(async () => 3);',
            'export const main = op()(async ({ use, signal }) => {',
            '  try { await use(fetchOne); }',
            '  catch (err) { if (signal.aborted) throw err; warn(err); }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'no-signal-swallow',
  noSignalSwallowRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
