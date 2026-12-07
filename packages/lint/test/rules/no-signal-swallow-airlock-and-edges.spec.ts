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

const valid: ValidCase[] = [];

const invalid: InvalidCase[] = [
  {
    name: '[no-signal-swallow] an airlock callback is judged with the signal of its context',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function classify(e: unknown): never;',
      'declare function log(e: unknown): void;',
      'export const loadPage = airlock({ classify })(async ({ signal }) => {',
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
            'export const loadPage = airlock({ classify })(async ({ signal }) => {',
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
  {
    name: '[no-signal-swallow] [AS-10] an airlock callback that renames the signal in its pattern is judged with the new name',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function classify(e: unknown): never;',
      'declare function log(e: unknown): void;',
      'export const loadPage = airlock({ classify })(async ({ signal: abort }) => {',
      '  try {',
      "    return await fetch('https://example.test', { signal: abort });",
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
            'export const loadPage = airlock({ classify })(async ({ signal: abort }) => {',
            '  try {',
            "    return await fetch('https://example.test', { signal: abort });",
            '  } catch (e) {',
            '    if (abort.aborted) throw e;',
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
  {
    name: '[no-signal-swallow] [AS-10] an airlock callback that takes the whole context is judged with `context.signal`',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function classify(e: unknown): never;',
      'declare function log(e: unknown): void;',
      'export const loadPage = airlock({ classify })(async (context) => {',
      '  try {',
      "    return await fetch('https://example.test', { signal: context.signal });",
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
            'export const loadPage = airlock({ classify })(async (context) => {',
            '  try {',
            "    return await fetch('https://example.test', { signal: context.signal });",
            '  } catch (e) {',
            '    if (context.signal.aborted) throw e;',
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
