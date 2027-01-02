import { describe, expect, it } from '@rstest/core';
import { readRepoFile } from './support/ci-workflow-test-support.ts';

const MEMO_PAGE = 'packages/cache/docs/memo.md';
const README = 'packages/cache/README.md';
const DEFAULT_PAGES: readonly (readonly [string, string, readonly string[]])[] = [
  [
    'packages/cache/docs/default-memo-capacity.md',
    'DEFAULT_MEMO_CAPACITY',
    [
      "import { strict as assert } from 'node:assert';",
      "import { DEFAULT_MEMO_CAPACITY, memo } from '@better-effect/cache';",
      "import { op, run } from '@better-effect/core';",
    ],
  ],
  [
    'packages/cache/docs/default-memo-in-flight.md',
    'DEFAULT_MEMO_IN_FLIGHT',
    [
      "import { strict as assert } from 'node:assert';",
      "import { DEFAULT_MEMO_IN_FLIGHT, memo } from '@better-effect/cache';",
      "import { all, op, run } from '@better-effect/core';",
    ],
  ],
];
const EXAMPLES_HEADING = '\n## Examples\n';
const TS_SAMPLE = /^```ts\n([\s\S]*?)^```$/gmu;

function examplesOf(page: string): string {
  return readRepoFile(page).split(EXAMPLES_HEADING)[1] ?? '';
}

function samplesOf(page: string): string {
  return [...examplesOf(page).matchAll(TS_SAMPLE)].map(([, code = '']) => code).join('\n');
}

function optionLine(option: string): string {
  const prose = examplesOf(MEMO_PAGE).replaceAll(TS_SAMPLE, '');
  return prose.split('\n').find((line) => line.startsWith(`- \`${option}\``)) ?? '';
}

function importsOf(page: string): readonly string[] {
  return [...samplesOf(page).matchAll(/^import .+;$/gmu)].map(([line = '']) => line);
}

describe('memo documentation and runnable samples', () => {
  it('[DMM-01] the memo page describes inFlight with its two values, default and TypeError, then capacity and ttl', () => {
    expect(optionLine("inFlight: 'share' | 'separate'")).toBe(
      "- `inFlight: 'share' | 'separate'` sets what a call does while a load for its key runs. The default, `'share'`, waits for that load and gets its outcome. With `'separate'`, the call starts a load of its own. `undefined` means the default, and `memo` throws a `TypeError` for any other value.",
    );
    expect(optionLine('capacity')).toBe(
      '- `capacity` is the number of keys that `memo` keeps: a positive whole number or `Infinity`. The default is `DEFAULT_MEMO_CAPACITY`, 1000 keys. Over the capacity, the key that was used least recently goes first.',
    );
    expect(optionLine('ttl')).toBe(
      '- `ttl` is how long an outcome stays, in milliseconds from the end of its load. It is a number, or a function that gets the outcome and the key and returns a number. With no `ttl`, an outcome does not expire.',
    );
  });

  it('[DMM-02] the memo page has a ts sample that sets inFlight, capacity and ttl', () => {
    const sampleOptions = [
      ...samplesOf(MEMO_PAGE).matchAll(/inFlight: 'separate'|capacity: 100|ttl: 60_000/gmu),
    ].map(([option = '']) => option);
    expect(sampleOptions).toStrictEqual(['capacity: 100', 'ttl: 60_000', "inFlight: 'separate'"]);
  });

  it('[DMM-03] both memo default pages have a ts sample with their exported constant import', () => {
    const sampleImports = DEFAULT_PAGES.map(([page]) => importsOf(page));
    expect(sampleImports).toStrictEqual(DEFAULT_PAGES.map(([, , imports]) => imports));
  });

  it('[DMM-04] [regression] the README names memo and does not say that the package has no public API', () => {
    const readme = readRepoFile(README);
    expect([
      readme.includes('`memo(factory, options)`'),
      readme.includes('no public API'),
      readme.includes('(empty)'),
    ]).toStrictEqual([true, false, false]);
  });
});
