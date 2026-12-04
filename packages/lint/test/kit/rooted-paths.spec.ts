import { describe, expect, it } from '@rstest/core';

interface Readers {
  readonly isUnderRootDir: (filename: string, cwd: string, dirs: readonly string[]) => boolean;
  readonly importsModule: (
    filename: string,
    cwd: string,
    specifier: string,
    modules: readonly string[],
  ) => boolean;
}

async function load<Name extends keyof Readers>(name: Name): Promise<Readers[Name]> {
  const found: unknown = Reflect.get(await import('../../src/kit/edges.ts'), name);
  if (typeof found !== 'function') throw new Error(`src/kit/edges.ts exports no ${name}`);
  return found as Readers[Name];
}

const ROOT = '/repo';
const DRIVE_ROOT = 'C:\\repo';
const LOWER_DRIVE_ROOT = 'c:\\repo';
const BORDER: readonly string[] = ['src/airlocks'];
const PACKAGE_BORDER: readonly string[] = ['packages/*/src/airlocks'];
const MODULES: readonly string[] = ['packages/core/src/airlock', 'packages/core/src/index'];
const SPEC = 'packages/core/test/a.spec.ts';

describe('lint/kit-rooted-paths', () => {
  it('[RP-01] a pattern with a star names one folder segment below the root (valid)', async () => {
    const isUnderRootDir = await load('isUnderRootDir');
    for (const file of [
      'packages/cache/src/airlocks/x.ts',
      '/repo/packages/cache/src/airlocks/a/x.ts',
    ]) {
      expect(isUnderRootDir(file, ROOT, PACKAGE_BORDER), file).toBe(true);
    }
    for (const file of [
      'packages/cache/test/airlocks/x.ts',
      'packages/a/b/src/airlocks/x.ts',
      '/other/packages/cache/src/airlocks/x.ts',
    ]) {
      expect(isUnderRootDir(file, ROOT, PACKAGE_BORDER), file).toBe(false);
    }
    expect(isUnderRootDir('packages/cache/src/airlocks/x.ts', ROOT, [''])).toBe(false);
    expect(isUnderRootDir('packages/cache/src/airlocks/x.ts', ROOT, [])).toBe(false);
  });

  it('[RP-02] a relative import names a module by where it ends up (valid)', async () => {
    const importsModule = await load('importsModule');
    const cases: readonly (readonly [string, string, string, boolean])[] = [
      [SPEC, ROOT, '../src/airlock.ts', true],
      [SPEC, ROOT, '../src/airlock.js', true],
      [SPEC, ROOT, '../src', true],
      ['/repo/packages/core/test/a.spec.ts', ROOT, '../src/airlock.ts', true],
      ['C:\\repo\\packages\\core\\test\\a.spec.ts', DRIVE_ROOT, '../src/airlock.ts', true],
      ['c:\\repo\\packages\\core\\test\\a.spec.ts', DRIVE_ROOT, '../src/airlock.ts', true],
      ['C:\\repo\\packages\\core\\test\\a.spec.ts', LOWER_DRIVE_ROOT, '../src/airlock.ts', true],
      ['D:\\repo\\packages\\core\\test\\a.spec.ts', DRIVE_ROOT, '../src/airlock.ts', false],
      [SPEC, ROOT, '@better-effect/core', false],
      [SPEC, ROOT, 'packages/core/src/airlock', false],
      ['packages/cache/src/memo.ts', ROOT, './airlock.ts', false],
      ['/other/packages/core/test/a.spec.ts', ROOT, '../src/airlock.ts', false],
      ['a.spec.ts', ROOT, '../packages/core/src/airlock.ts', false],
      ['/repo/a.spec.ts', ROOT, '../other/packages/core/src/airlock.ts', false],
      ['/repo/a.spec.ts', ROOT, '../repo/packages/core/src/airlock.ts', true],
      ['..checks/a.spec.ts', ROOT, '../packages/core/src/airlock.ts', true],
    ];
    for (const [file, root, specifier, expected] of cases) {
      const label = `${specifier} in ${file} below ${root}`;
      expect(importsModule(file, root, specifier, MODULES), label).toBe(expected);
    }
  });

  it('[RP-03] a rooted path counts only inside the root, after "." and ".." (invalid)', async () => {
    const isUnderRootDir = await load('isUnderRootDir');
    for (const file of [
      '/src/airlocks/x.ts',
      '/repository/src/airlocks/x.ts',
      '/repo/src/airlocks/../x.ts',
      'src/airlocks/../x.ts',
      '../src/airlocks/x.ts',
      '/repo/../src/airlocks/x.ts',
    ]) {
      expect(isUnderRootDir(file, ROOT, BORDER), file).toBe(false);
    }
    for (const file of [
      '..checks/../src/airlocks/x.ts',
      '/repo/test/../src/airlocks/x.ts',
      '/repo//src/./airlocks/x.ts',
    ]) {
      expect(isUnderRootDir(file, ROOT, BORDER), file).toBe(true);
    }
    expect(isUnderRootDir('/src/airlocks/x.ts', '/', BORDER)).toBe(true);
  });

  it('[RP-04] a Windows root counts on its own drive only (invalid)', async () => {
    const isUnderRootDir = await load('isUnderRootDir');
    for (const file of ['C:\\repo\\src\\airlocks\\x.ts', 'c:\\repo\\src\\airlocks\\x.ts']) {
      expect(isUnderRootDir(file, DRIVE_ROOT, BORDER), file).toBe(true);
    }
    for (const file of [
      'C:\\src\\airlocks\\x.ts',
      'D:\\repo\\src\\airlocks\\x.ts',
      'd:\\repo\\src\\airlocks\\x.ts',
      'C:\\repo\\src\\airlocks\\..\\x.ts',
      'C:\\repo\\..\\..\\src\\airlocks\\x.ts',
    ]) {
      expect(isUnderRootDir(file, DRIVE_ROOT, BORDER), file).toBe(false);
    }
    expect(isUnderRootDir('C:\\repo\\src\\airlocks\\x.ts', LOWER_DRIVE_ROOT, BORDER)).toBe(true);
    expect(isUnderRootDir('D:\\src\\airlocks\\x.ts', DRIVE_ROOT, ['*/src/airlocks'])).toBe(false);
  });
});
