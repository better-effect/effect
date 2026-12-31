import { describe, expect, it } from '@rstest/core';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { kernelBoundaryRule } from '../../src/rules/kernel-boundary.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { eslintMessages } from '../support/options.ts';

const SAMPLE_FILE = 'src/memo.ts';
const TYPESCRIPT: Linter.LanguageOptions = { parser: tseslint.parser };

const SYNC_WHAT =
  'a `catch` clause around a synchronous call is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)';
const SYNC_FIX =
  'move the call into a file under `airlocks/`, wrap it there in `airlockSync(call, toFailure)`, and rethrow through `panic()`, never with `throw`. Guide: https://better-effect.dev/api/core/airlockSync';
const SYNC_MESSAGE = `${SYNC_WHAT}. Fix: ${SYNC_FIX}`;

const ASYNC_WHAT =
  'a `catch` clause is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)';
const ASYNC_FIX = 'read the outcome with `settle`';
const ASYNC_MESSAGE = `${ASYNC_WHAT}. Fix: ${ASYNC_FIX}`;

function source(...lines: readonly string[]): string {
  return lines.join('\n');
}

function catchAt(code: string, messageId: string): ExpectedReport {
  const rows = code.split('\n');
  const index = rows.findIndex((row) => row.includes('} catch'));
  const text = rows[index] ?? '';
  return reportAt(messageId, index + 1, text.indexOf('catch') + 1);
}

function reported(name: string, code: string, messageId: string): InvalidCase {
  return { name, code, errors: [catchAt(code, messageId)], filename: SAMPLE_FILE };
}

const SYNC_TRY = source(
  'declare const text: string;',
  'export function read(): unknown {',
  '  try {',
  '    return JSON.parse(text);',
  '  } catch {',
  '    return undefined;',
  '  }',
  '}',
);

const AWAIT_TRY = source(
  'declare function load(): Promise<number>;',
  'export async function read(): Promise<number | undefined> {',
  '  try {',
  '    return await load();',
  '  } catch {',
  '    return undefined;',
  '  }',
  '}',
);

const NESTED_AWAIT = source(
  'declare const text: string;',
  'export function read(): unknown {',
  '  try {',
  '    const parse = async (value: string): Promise<unknown> => {',
  '      return await JSON.parse(value);',
  '    };',
  '    return parse(text);',
  '  } catch {',
  '    return undefined;',
  '  }',
  '}',
);

const FOR_AWAIT = source(
  'declare function pages(): AsyncIterable<number>;',
  'export async function read(): Promise<number> {',
  '  try {',
  '    let total = 0;',
  '    for await (const page of pages()) {',
  '      total += page;',
  '    }',
  '    return total;',
  '  } catch {',
  '    return 0;',
  '  }',
  '}',
);

const AWAIT_USING = source(
  'declare function open(): AsyncDisposable;',
  'export async function read(): Promise<number> {',
  '  try {',
  '    await using resource = open();',
  '    return 1;',
  '  } catch {',
  '    return 0;',
  '  }',
  '}',
);

const AWAIT_IN_CATCH = source(
  'declare function recover(): Promise<number>;',
  'export async function read(): Promise<number> {',
  '  try {',
  '    return JSON.parse("1");',
  '  } catch {',
  '    return await recover();',
  '  }',
  '}',
);

const invalid: InvalidCase[] = [
  reported(
    '[KSC-01] a `try` block with no `await` gets `rawCatchSync` @DL-409',
    SYNC_TRY,
    'rawCatchSync',
  ),
  reported(
    '[KSC-02] [regression] a `try` block with an `await` keeps `rawCatch`',
    AWAIT_TRY,
    'rawCatch',
  ),
  reported(
    '[KSC-03] an `await` inside a nested function does not count',
    NESTED_AWAIT,
    'rawCatchSync',
  ),
  reported('[KSC-04] [regression] a `for await` loop counts', FOR_AWAIT, 'rawCatch'),
  reported('[KSC-05] [regression] an `await using` declaration counts', AWAIT_USING, 'rawCatch'),
  reported(
    '[KSC-06] an `await` in the `catch` clause alone does not count',
    AWAIT_IN_CATCH,
    'rawCatchSync',
  ),
];

runRuleCases(
  'kernel-boundary',
  kernelBoundaryRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('kernel-boundary synchronous and asynchronous catch messages', () => {
  it('[KSC-07] the full message of a synchronous `try` @DL-409', () => {
    const messages = eslintMessages(
      { 'kernel-boundary': kernelBoundaryRule },
      SYNC_TRY,
      SAMPLE_FILE,
      TYPESCRIPT,
    );

    expect(messages.map((message) => message.message)).toStrictEqual([SYNC_MESSAGE]);
  });

  it('[KSC-08] [regression] the full message of an asynchronous `try`', () => {
    const messages = eslintMessages(
      { 'kernel-boundary': kernelBoundaryRule },
      AWAIT_TRY,
      SAMPLE_FILE,
      TYPESCRIPT,
    );

    expect(messages.map((message) => message.message)).toStrictEqual([ASYNC_MESSAGE]);
  });
});
