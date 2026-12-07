import { afterAll, describe, expect, it, rs } from '@rstest/core';
import {
  LEFT_NOT_A_SINGLE_RETURN,
  LEFT_NOT_ALLOW_LISTED,
  LEFT_NOT_AN_ARROW,
} from '../src/check/fix-sites.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  awaitSource,
  bothRulesReport,
  cleanupProjects,
  fixtureProject,
  rewrite,
} from './support/check-fix-sites.ts';

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

const FILE = 'test/a.spec.ts';
const NO_FIXES = 'check --fix: no mechanical fixes';

const MECHANICAL: ReadonlyArray<readonly [string, string, string]> = [
  ['CFR-01', 'async () => 1', 'async () => Promise.resolve(1)'],
  ['CFR-01', "async () => 'v'", "async () => Promise.resolve('v')"],
  ['CFR-01', 'async () => true', 'async () => Promise.resolve(true)'],
  ['CFR-01', 'async () => null', 'async () => Promise.resolve(null)'],
  ['CFR-01', 'async () => undefined', 'async () => Promise.resolve(undefined)'],
  ['CFR-01', 'async () => 10n', 'async () => Promise.resolve(10n)'],
  ['CFR-01', 'async () => `ok`', 'async () => Promise.resolve(`ok`)'],
  ['CFR-02', 'async () => { return 1; }', 'async () => Promise.resolve(1)'],
  ['CFR-02', 'async () => { return; }', 'async () => Promise.resolve()'],
  ['CFR-03', 'async () => value', 'async () => Promise.resolve(value)'],
  ['CFR-03', 'async (input: number) => input', 'async (input: number) => Promise.resolve(input)'],
  ['CFR-04', "async () => [1, 'a', value]", "async () => Promise.resolve([1, 'a', value])"],
  [
    'CFR-04',
    'async (input: number) => ({ a: 1, input, value })',
    'async (input: number) => Promise.resolve({ a: 1, input, value })',
  ],
  [
    'CFR-04',
    "async () => { return { a: [1, { b: 'x' }] }; }",
    "async () => Promise.resolve({ a: [1, { b: 'x' }] })",
  ],
  [
    'CFR-05',
    'async (a: number): Promise<number> => 1',
    'async (a: number): Promise<number> => Promise.resolve(1)',
  ],
  ['CFR-05', 'async (a = make()) => 1', 'async (a = make()) => Promise.resolve(1)'],
];

const LEFT: ReadonlyArray<readonly [string, string, string]> = [
  ['CFR-07', 'async () => { throw bug; }', LEFT_NOT_A_SINGLE_RETURN],
  ['CFR-07', 'async () => { const x = 1; return x; }', LEFT_NOT_A_SINGLE_RETURN],
  ['CFR-07', 'async () => { if (flag) { return 1; } return 2; }', LEFT_NOT_A_SINGLE_RETURN],
  ['CFR-07', 'async () => { /* why */ return 1; }', LEFT_NOT_A_SINGLE_RETURN],
  ['CFR-08', 'async () => make()', LEFT_NOT_ALLOW_LISTED],
  [
    'CFR-08',
    'async ({ fail }: { fail: (e: Error) => number }) => fail(error)',
    LEFT_NOT_ALLOW_LISTED,
  ],
  ['CFR-08', 'async () => imported', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => counter', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => NaN', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => config.value', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => [1, make()]', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => ({ ...base })', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => ({ [key]: 1 })', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => ({ get a() { return 1; } })', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => ({ run() { return 1; } })', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => -1', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => 1 + 2', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => `a${value}`', LEFT_NOT_ALLOW_LISTED],
  ['CFR-08', 'async () => void 0', LEFT_NOT_ALLOW_LISTED],
  ['CFR-09', 'async function () { return 1; }', LEFT_NOT_AN_ARROW],
];

const NOT_A_SITE: ReadonlyArray<readonly [string, string]> = [
  ['CFR-06', 'async () => {}'],
  ['CFR-10', 'async () => { await make(); }'],
  ['CFR-10', 'async () => Promise.resolve(1)'],
];

describe('check --fix: await-free callbacks', () => {
  for (const [id, before, after] of MECHANICAL) {
    it(`[${id}] rewrites ${before}`, async () => {
      const dir = await fixtureProject({ [FILE]: awaitSource(before) });
      const result = await rewrite(dir, FILE);
      expect(result.text).toBe(awaitSource(after));
      expect(result.lines.some((line) => line.includes('mechanical (allow-list)'))).toBe(true);
    });
  }

  for (const [id, before, suggestion] of LEFT) {
    it(`[${id}] leaves ${before} for the agent`, async () => {
      const original = awaitSource(before);
      const dir = await fixtureProject({ [FILE]: original });
      const result = await rewrite(dir, FILE);
      expect(result.text).toBe(original);
      expect(result.lines[0]).toBe(NO_FIXES);
      expect(result.lines.some((line) => line.includes(`left for the agent: ${suggestion}`))).toBe(
        true,
      );
    });
  }

  for (const [id, before] of NOT_A_SITE) {
    it(`[${id}] [regression] does not name ${before}`, async () => {
      const original = awaitSource(before);
      const dir = await fixtureProject({ [FILE]: original });
      const result = await rewrite(dir, FILE);
      expect(result.text).toBe(original);
      expect(result.lines.some((line) => line.includes('@typescript-eslint/require-await'))).toBe(
        false,
      );
    });
  }

  it('[CFR-11] [regression] ignores a non-test file', async () => {
    const original = awaitSource('async () => 1');
    const dir = await fixtureProject({ 'src/a.ts': original });
    const result = await rewrite(dir, 'src/a.ts');
    expect(result.text).toBe(original);
    expect(result.lines.some((line) => line.includes('@typescript-eslint/require-await'))).toBe(
      false,
    );
  });

  it('[CFR-12] rewrites sites below a disable directive and keeps the directive', async () => {
    const directive = '/* eslint-disable @typescript-eslint/require-await */\n';
    const dir = await fixtureProject({ [FILE]: directive + awaitSource('async () => 1') });
    const result = await rewrite(dir, FILE);
    expect(result.text).toBe(directive + awaitSource('async () => Promise.resolve(1)'));
  });

  it('[CFR-13] leaves both type-aware rules with no finding on every output', async () => {
    for (const [, before] of MECHANICAL) {
      const dir = await fixtureProject({ [FILE]: awaitSource(before) });
      expect(await bothRulesReport(dir, FILE)).toBeGreaterThan(0);
      await rewrite(dir, FILE);
      expect(await bothRulesReport(dir, FILE)).toBe(0);
    }
  });

  it('[CFR-14] reaches a fixed point on a second run', async () => {
    const dir = await fixtureProject({ [FILE]: awaitSource('async () => 1') });
    const first = await rewrite(dir, FILE);
    expect(first.text).toContain('Promise.resolve(1)');
    const second = await rewrite(dir, FILE);
    expect(second.text).toBe(first.text);
    expect(second.lines[0]).toBe(NO_FIXES);
    expect(second.lines.some((line) => line.includes('mechanical (allow-list)'))).toBe(false);
  });
});
