import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { liftAirlocks } from '../src/airlock-lift.ts';
import { airlockTargetOf } from '../src/airlock-target.ts';
import { NO_RETRY_TEXT, isUsableHelper } from '../src/no-retry-helper.ts';

const MARK = 'be-created-x';
const CALL = `export const a = airlock({ classify: (c) => c, retryOnError: false, '${MARK}': true })(load);`;
const CORE = `import { airlock } from '@better-effect/core';`;

function kindOf(extra: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'review-1412-'));
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'src/load.ts'), 'export const x = 1;\n');
  const compilerOptions = { composite: true, rootDir: 'src', outDir: 'dist' };
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions, ...extra }));
  return airlockTargetOf(dir, 'src/load.ts', ['src/airlocks']).kind;
}

const lifted = (...rows: readonly string[]): string =>
  liftAirlocks({
    file: 'src/a.ts',
    text: [CORE, ...rows, CALL, ''].join('\n'),
    mark: MARK,
    target: 'src/airlocks/no-retry.ts',
    style: '.js',
  }) ?? '';

const helper = (signature: string): boolean =>
  isUsableHelper(
    NO_RETRY_TEXT.replace('<E>(classify: (thrown: unknown) => E): Airlock<E>', signature),
  );

describe('review round 4 of #1412', () => {
  it('composite file selection', () => {
    expect(kindOf({ include: ['src'] })).toBe('folder');
    expect(kindOf({ include: ['src/'] })).toBe('folder');
    expect(kindOf({ include: ['src'], files: ['src/load.ts'] })).toBe('folder');
    expect(kindOf({})).toBe('folder');
    expect(kindOf({ files: ['src/load.ts'] })).toBe('inline');
    expect(kindOf({ include: ['src'], exclude: ['src/airlocks/'] })).toBe('inline');
    expect(kindOf({ include: ['src'], exclude: ['src/./airlocks'] })).toBe('inline');
  });

  it('unused core import', () => {
    for (const row of [
      'export const meta = { airlock: 1 };',
      'export const b = ({ airlock: 1 }).airlock;',
      'export type Meta = { airlock: number };',
    ]) {
      expect(lifted(row), row).not.toContain(CORE);
    }
    for (const row of [
      'export const ref = airlock;',
      'export const ref = { airlock };',
      'export { airlock };',
      'export type Ref = typeof airlock;',
    ]) {
      expect(lifted(row), row).toContain(CORE);
    }
  });

  it('asset import keeps the compiler style', () => {
    expect(lifted(`import './theme.scss';`)).toContain(`'./airlocks/no-retry.js'`);
  });

  it('helper signatures', () => {
    const typed = '<E>(classify: (thrown: unknown) => E';
    expect(isUsableHelper(NO_RETRY_TEXT)).toBe(true);
    expect(helper(`${typed}, ...args: [count?: number]): Airlock<E>`)).toBe(true);
    expect(helper(`${typed}, ...args: [...counts: number[]]): Airlock<E>`)).toBe(true);
    expect(helper(`${typed}, ...args: [count: number]): Airlock<E>`)).toBe(false);
    expect(helper('<E>(classify: () => E): Airlock<E>')).toBe(false);
    expect(helper('(classify: (cause: unknown) => string): Airlock<string>')).toBe(false);
    expect(helper('<Airlock>(classify: (cause: unknown) => Airlock): Airlock')).toBe(false);
    expect(isUsableHelper(NO_RETRY_TEXT.slice(0, NO_RETRY_TEXT.indexOf('  return')))).toBe(false);
  });
});
