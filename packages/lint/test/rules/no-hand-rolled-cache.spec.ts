import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { messagesOf, rowOf } from '../../src/catalogue.ts';
import { noHandRolledCacheRule } from '../../src/rules/no-hand-rolled-cache.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const ID = 'no-hand-rolled-cache';

const HEAD = [
  "import { op } from '@better-effect/core';",
  'declare const cache: Map<string, { at: number; value: string }>;',
  'declare const store: Record<string, { at: number; value: string }>;',
  'declare const pairs: Map<string, [string, number]>;',
  'declare const entry: { expires: number; value: string };',
  'declare const task: { until: number; name: string };',
  'declare const key: string;',
  'declare const TTL: number;',
  'declare const since: number;',
  'declare const start: number;',
  'declare const limit: number;',
  'declare const maxAge: number;',
  'declare const items: readonly number[];',
  'declare const clock: () => number;',
  'declare function now(): number;',
  'declare function ok(value: string): string;',
  'declare class TimeoutError extends Error {',
  '  constructor(name: string);',
  '}',
];

function titleOf(name: string): string {
  const space = name.indexOf(' ');
  return `[${ID}][${name.slice(0, space)}] ${name.slice(space + 1)}`;
}

function positionOf(code: string, comparison: string): readonly [line: number, column: number] {
  const index = code.indexOf(comparison);
  if (index < 0) panic(new Error(`the case holds no "${comparison}"`));
  const before = code.slice(0, index);
  return [before.split('\n').length, index - (before.lastIndexOf('\n') + 1) + 1];
}

function invalid1(
  name: string,
  body: readonly string[],
  comparison: string,
  entryName: string,
  time: string,
): InvalidCase {
  const code = lines(...HEAD, ...body);
  const [line, column] = positionOf(code, comparison);
  const errors: ExpectedReport[] = [
    reportAt('handRolledCache', line, column, { entry: entryName, time }),
  ];
  return { name: titleOf(name), code, errors, output: null };
}

function valid1(name: string, body: readonly string[]): ValidCase {
  return { name: titleOf(name), code: lines(...HEAD, ...body) };
}

const invalid: InvalidCase[] = [
  invalid1(
    'HRC-01 an op reads a module map and returns the value while now() minus its stored time is under the ttl',
    [
      "const lookup = op('lookup')(async () => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && now() - hit.at < TTL) return hit.value;',
      '  return undefined;',
      '});',
    ],
    'now() - hit.at < TTL',
    'hit',
    'hit.at',
  ),
  invalid1(
    'HRC-02 an arrow body that compares entry.expires with Date.now() and returns entry.value is reported',
    ["const read = op('read')(async () => entry.expires > Date.now() ? entry.value : undefined);"],
    'entry.expires > Date.now()',
    'entry',
    'entry.expires',
  ),
  invalid1(
    'HRC-03 a tuple entry with a stored time at index 1 and a value at index 0 is reported',
    [
      "const read = op('read')(async () => {",
      '  const hit = pairs.get(key);',
      '  if (hit !== undefined && Date.now() - hit[1] < 500) return hit[0];',
      '  return undefined;',
      '});',
    ],
    'Date.now() - hit[1] < 500',
    'hit',
    'hit[1]',
  ),
  invalid1(
    'HRC-04 the hitOf shape of #3112 inside an op body, with an injected clock(), is reported',
    [
      "const load = op('load')(async () => {",
      '  const stored = cache.get(key);',
      '  if (stored === undefined || stored.at < since) return undefined;',
      '  if (maxAge !== undefined && clock() - stored.at >= maxAge) return undefined;',
      '  return ok(stored.value);',
      '});',
    ],
    'clock() - stored.at >= maxAge',
    'stored',
    'stored.at',
  ),
  invalid1(
    'HRC-05 a now() that the op destructures from its context is a clock read',
    [
      "const lookup = op('lookup')(async ({ now }) => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && now() - hit.at < TTL) return hit.value;',
      '  return undefined;',
      '});',
    ],
    'now() - hit.at < TTL',
    'hit',
    'hit.at',
  ),
  invalid1(
    'HRC-06 ctx.now() is a clock read',
    [
      "const lookup = op('lookup')(async (ctx) => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && ctx.now() - hit.at < TTL) return hit.value;',
      '  return undefined;',
      '});',
    ],
    'ctx.now() - hit.at < TTL',
    'hit',
    'hit.at',
  ),
  invalid1(
    'HRC-07 performance.now() is a clock read',
    [
      "const lookup = op('lookup')(async () => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && performance.now() - hit.at < TTL) return hit.value;',
      '  return undefined;',
      '});',
    ],
    'performance.now() - hit.at < TTL',
    'hit',
    'hit.at',
  ),
  invalid1(
    'HRC-08 new Date().getTime() is a clock read',
    [
      "const lookup = op('lookup')(async () => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && new Date().getTime() - hit.at < TTL) return hit.value;',
      '  return undefined;',
      '});',
    ],
    'new Date().getTime() - hit.at < TTL',
    'hit',
    'hit.at',
  ),
  invalid1(
    'HRC-09 a plain object record that is read by key is reported like a map',
    [
      "const lookup = op('lookup')(async () => {",
      '  const hit = store[key];',
      '  if (hit !== undefined && Date.now() - hit.at < TTL) return hit.value;',
      '  return undefined;',
      '});',
    ],
    'Date.now() - hit.at < TTL',
    'hit',
    'hit.at',
  ),
  invalid1(
    'HRC-22 a bare new Date() with no argument is a clock read',
    ["const read = op('read')(async () => entry.expires < new Date() ? entry.value : undefined);"],
    'entry.expires < new Date()',
    'entry',
    'entry.expires',
  ),
  invalid1(
    'HRC-25 a compare in a helper that sits inside the op body is reported',
    [
      "const read = op('read')(async () => {",
      '  const fresh = (hit: { at: number; value: string }) =>',
      '    hit.at > Date.now() ? hit.value : undefined;',
      '  return fresh(cache.get(key));',
      '});',
    ],
    'hit.at > Date.now()',
    'hit',
    'hit.at',
  ),
];

const valid: ValidCase[] = [
  {
    name: `[${ID}][HRC-10] memo from @better-effect/cache is the fix, so it is not reported`,
    code: lines(
      "import { memo } from '@better-effect/cache';",
      'declare function fetchUser(id: string): unknown;',
      'export const loadUser = memo((id: string) => fetchUser(id), {',
      '  key: (id: string) => id,',
      '  ttl: 60_000,',
      '});',
    ),
  },
  valid1('HRC-11 a timeout that compares the clock with a local start is not a cache', [
    "const waited = op('waited')(async () => {",
    '  return Date.now() - start > limit;',
    '});',
  ]),
  valid1(
    'HRC-12 a member compare with the clock that only returns undefined and 1 is not reported',
    [
      "const stale = op('stale')(async () => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && Date.now() - hit.at > TTL) return undefined;',
      '  return 1;',
      '});',
    ],
  ),
  valid1('HRC-13 a deadline that throws and returns no member of the compared object', [
    "const guard = op('guard')(async () => {",
    '  if (task.until < Date.now()) throw new TimeoutError(task.name);',
    '  return 1;',
    '});',
  ]),
  valid1(
    'HRC-14 a return of the other member inside a nested callback is not the return of the compare',
    [
      "const read = op('read')(async () => {",
      '  const hit = cache.get(key);',
      '  const fresh = hit !== undefined && Date.now() - hit.at < TTL;',
      '  items.forEach(() => {',
      '    return hit?.value;',
      '  });',
      '  return fresh;',
      '});',
    ],
  ),
  valid1(
    'HRC-15 a compare of the stored time with a plain number, not a clock read, is not reported',
    [
      "const read = op('read')(async () => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && hit.at < since) return hit.value;',
      '  return undefined;',
      '});',
    ],
  ),
  valid1('HRC-16 a computed key that is not a literal is not reported', [
    "const read = op('read')(async () => {",
    '  const hit = cache.get(key);',
    '  if (hit !== undefined && Date.now() - hit[key] < TTL) return hit.value;',
    '  return undefined;',
    '});',
  ]),
  valid1('HRC-17 a return of the same member that the compare reads is not reported', [
    "const read = op('read')(async () => {",
    '  const hit = cache.get(key);',
    '  if (hit !== undefined && Date.now() - hit.at < TTL) return hit.at;',
    '  return undefined;',
    '});',
  ]),
  valid1(
    'HRC-20 the hitOf of packages/tools/pick/src/cache.ts, a plain function with no op, is not reported',
    [
      'let hits = 0;',
      'const hitOf = (',
      '  stored: { value: string; writtenAt: number } | undefined,',
      '  age: number | undefined,',
      '  threshold: number,',
      '): string | undefined => {',
      '  if (stored === undefined || stored.writtenAt < threshold) return undefined;',
      '  if (age !== undefined && clock() - stored.writtenAt >= age) return undefined;',
      '  hits += 1;',
      '  return ok(stored.value);',
      '};',
    ],
  ),
  {
    name: `[${ID}][HRC-21] the HRC-01 shape inside a function that an op from another module takes is not reported`,
    code: lines(
      "import { op } from './local-op.ts';",
      'declare const cache: Map<string, { at: number; value: string }>;',
      'declare const key: string;',
      'declare const TTL: number;',
      'declare function now(): number;',
      "export const lookup = op('lookup')(async () => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && now() - hit.at < TTL) return hit.value;',
      '  return undefined;',
      '});',
    ),
  },
  valid1('HRC-23 new Date(0) has an argument and is not a clock read', [
    "const read = op('read')(async () => entry.expires < new Date(0) ? entry.value : undefined);",
  ]),
  valid1('HRC-24 now(1) has an argument and is not a clock read', [
    "const read = op('read')(async () => entry.expires < now(1) ? entry.value : undefined);",
  ]),
  valid1(
    'HRC-26 a compare whose op returns a callback that reads the other member is not a cache',
    [
      "const read = op('read')(async () => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && Date.now() - hit.at < TTL) return () => hit.value;',
      '  return undefined;',
      '});',
    ],
  ),
  valid1(
    'HRC-27 a block-bodied callback returned by the op that reads the other member is not a cache',
    [
      "const read = op('read')(async () => {",
      '  const hit = cache.get(key);',
      '  if (hit !== undefined && Date.now() - hit.at < TTL) {',
      '    return () => {',
      '      return hit.value;',
      '    };',
      '  }',
      '  return undefined;',
      '});',
    ],
  ),
];

runRuleCases(ID, noHandRolledCacheRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('[no-hand-rolled-cache] the catalogue row and the message', () => {
  it('[HRC-18] the row has the kind, severity, presets, host and gates of the plan', () => {
    const row = rowOf(ID);
    expect(row).toMatchObject({
      id: ID,
      kind: 'enforce',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      engine: 'L1+L3',
      presets: ['recommended', 'strict', 'migrate-from-effect'],
      host: ['oxlint'],
      status: 'built',
      internal: [
        { gate: 'root', level: 'error' },
        { gate: 'changed', level: 'error' },
      ],
      docRow: 'D1 DL-34',
      goal: 'A value cached with an age limit comes from memo (DL-34, QG-11)',
    });
    expect(row?.requires).toBeUndefined();
  });

  it('[HRC-19] the message is the what, then Fix, then one memo action that keeps a shared file store out', () => {
    const text = messagesOf(ID)['handRolledCache'] ?? '';
    expect(text).toBe(
      '`{{entry}}` is returned only while its stored time `{{time}}` is younger than the clock, so this op holds a hand-written time-to-live cache, which only a cache that other processes share (a file store) may keep, with an inline disable that gives the reason (DL-368). Fix: move the load into an op factory and wrap it in `memo` from `@better-effect/cache`: `const loadUser = memo((id: string) => fetchUser(id), { key: (id) => id, ttl: 60_000 })`, where `fetchUser` returns an op',
    );
    expect(text).toContain('`memo` from `@better-effect/cache`');
    expect(text).toContain('op factory');
    expect(text).toContain('inline disable');
  });
});
