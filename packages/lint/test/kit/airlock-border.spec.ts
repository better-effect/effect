import { afterAll, describe, expect, it } from '@rstest/core';
import { causeOf, panic } from '@better-effect/kernel';
import { findBorder } from '../../src/airlocks/border-search.ts';
import { isInBorder } from '../../src/kit/airlock-border.ts';
import type { Border } from '../../src/kit/airlock-border.ts';
import { makeProjects, removeProjects } from '../support/airlock-projects.ts';

function borderFor(file: string, cwd: string, airlockDirs: readonly string[]): Border {
  const found = findBorder(file, cwd, airlockDirs);
  return found.kind === 'ok' ? found.value : panic(causeOf(found));
}

const projects = makeProjects();
const { root, at } = projects;
const NO_DIRS: readonly string[] = [];
const WINDOWS_ROOT = 'C:\\repo';

afterAll(() => {
  removeProjects(projects);
});

function bordersOf(file: string, airlockDirs: readonly string[] = NO_DIRS): readonly string[] {
  return borderFor(file, root, airlockDirs).borders;
}

function isInside(
  file: string,
  reference: string,
  airlockDirs: readonly string[] = NO_DIRS,
): boolean {
  return isInBorder(file, root, borderFor(reference, root, airlockDirs));
}

describe('findBorder and isInBorder', () => {
  it('[AB-01] an Nx-style package has src/airlocks as its border (valid)', () => {
    const found = borderFor(at('nx', 'src/memo.ts'), root, NO_DIRS);
    expect(found).toStrictEqual({ borders: ['nx/src/airlocks'] });
    expect(isInBorder(at('nx', 'src/airlocks/store.ts'), root, found)).toBe(true);
    expect(isInBorder(at('nx', 'src/memo.ts'), root, found)).toBe(false);
  });

  it('[AB-02] a rootDir that names the scripts folder makes scripts/airlocks the border and not airlocks at the project folder (valid and invalid)', () => {
    const reference = at('tool', 'scripts/memo.ts');
    expect(bordersOf(reference)).toStrictEqual(['tool/scripts/airlocks']);
    expect(isInside(at('tool', 'scripts/airlocks/x.ts'), reference)).toBe(true);
    expect(isInside(at('tool', 'airlocks/x.ts'), reference)).toBe(false);
  });

  it('[AB-03] a plain project with a src folder has src/airlocks as its border (valid)', () => {
    expect(bordersOf(at('plain', 'src/memo.ts'))).toStrictEqual(['plain/src/airlocks']);
  });

  it('[AB-04] a project without a src folder has airlocks at its own folder (valid)', () => {
    const reference = at('bare', 'memo.ts');
    expect(bordersOf(reference)).toStrictEqual(['bare/airlocks']);
    expect(isInside(at('bare', 'airlocks/x.ts'), reference)).toBe(true);
    expect(isInside(at('bare', 'src/airlocks/x.ts'), reference)).toBe(false);
  });

  it('[AB-05] the nearest tsconfig.json decides and the outer source root is not used for inner files (valid and invalid)', () => {
    expect(bordersOf(at('nested', 'inner/lib/memo.ts'))).toStrictEqual([
      'nested/inner/lib/airlocks',
    ]);
    expect(bordersOf(at('nested', 'inner/src/memo.ts'))).toStrictEqual([
      'nested/inner/lib/airlocks',
    ]);
    expect(bordersOf(at('nested', 'src/memo.ts'))).toStrictEqual(['nested/src/airlocks']);
    const inner = at('nested', 'inner/src/memo.ts');
    expect(isInside(at('nested', 'inner/src/airlocks/x.ts'), inner)).toBe(false);
    expect(isInside(at('nested', 'src/airlocks/x.ts'), inner)).toBe(false);
  });

  it('[AB-06] include gives the common folder of its static prefixes, two roots give the project folder, and rootDir wins (valid)', () => {
    expect(bordersOf(at('included', 'app/lib/memo.ts'))).toStrictEqual(['included/app/airlocks']);
    expect(bordersOf(at('split', 'scripts/memo.ts'))).toStrictEqual(['split/airlocks']);
    expect(bordersOf(at('rooted', 'app/memo.ts'))).toStrictEqual(['rooted/lib/airlocks']);
  });

  it('[AB-07] a project with only a package.json is its folder and gets src/airlocks (valid)', () => {
    expect(bordersOf(at('manifest', 'src/deep/memo.ts'))).toStrictEqual(['manifest/src/airlocks']);
  });

  it('[AB-08] a tsconfig.json with comments and trailing commas is read, and a double slash inside a string stays (valid)', () => {
    expect(borderFor(at('jsonc', 'lib/sub/memo.ts'), root, NO_DIRS)).toStrictEqual({
      borders: ['jsonc/lib/sub/airlocks'],
    });
  });

  it('[AB-09] a tsconfig.json that is not JSON gives its path and a reason, and no border (invalid)', () => {
    const found = borderFor(at('broken', 'src/memo.ts'), root, NO_DIRS);
    expect(found.borders).toStrictEqual([]);
    expect(found.unreadable?.config).toBe('broken/tsconfig.json');
    expect(found.unreadable?.reason.length).toBeGreaterThan(0);
    expect(isInBorder(at('broken', 'src/airlocks/x.ts'), root, found)).toBe(false);
  });

  it('[AB-10] a folder named tsconfig.json gives its path and a reason, and no border (exceptional)', () => {
    const found = borderFor(at('unreadable', 'src/memo.ts'), root, NO_DIRS);
    expect(found.borders).toStrictEqual([]);
    expect(found.unreadable?.config).toBe('unreadable/tsconfig.json');
    expect(found.unreadable?.reason.length).toBeGreaterThan(0);
  });

  it('[AB-11] with no tsconfig.json or package.json above the file the working folder is the project (valid)', () => {
    const cwd = at('empty');
    const file = at('empty', 'src/memo.ts');
    const found = borderFor(file, cwd, NO_DIRS);
    expect(found).toStrictEqual({ borders: ['src/airlocks'] });
    expect(isInBorder(at('empty', 'src/airlocks/x.ts'), cwd, found)).toBe(true);
  });

  it('[AB-12] airlockDirs folders are borders besides the detected one, and * is one segment (valid and invalid)', () => {
    const dirs = ['nx/gateways', 'nx/*/ports'];
    const reference = at('nx', 'src/memo.ts');
    expect(bordersOf(reference, dirs)).toStrictEqual([
      'nx/src/airlocks',
      'nx/gateways',
      'nx/*/ports',
    ]);
    expect(isInside(at('nx', 'gateways/x.ts'), reference, dirs)).toBe(true);
    expect(isInside(at('nx', 'a/ports/x.ts'), reference, dirs)).toBe(true);
    expect(isInside(at('nx', 'src/airlocks/x.ts'), reference, dirs)).toBe(true);
    expect(isInside(at('nx', 'a/b/ports/x.ts'), reference, dirs)).toBe(false);
  });

  it('[AB-13] a deep file of the border is inside, and paths that only look like the border are not (invalid)', () => {
    const reference = at('nx', 'src/memo.ts');
    expect(isInside(at('nx', 'src/airlocks/deep/x.ts'), reference)).toBe(true);
    for (const outside of [
      'src/airlocks.ts',
      'src/airlocks-x/x.ts',
      'test/airlocks/x.ts',
      'airlocks/x.ts',
    ]) {
      expect(isInside(at('nx', outside), reference), outside).toBe(false);
    }
    expect(isInside(`${at('nx', 'src/airlocks')}/../x.ts`, reference)).toBe(false);
  });

  it('[AB-14] a Windows drive path with a Windows working folder is judged by text and reads no file (exceptional)', () => {
    const found = borderFor('C:\\repo\\src\\memo.ts', WINDOWS_ROOT, NO_DIRS);
    expect(found).toStrictEqual({ borders: ['airlocks'] });
    expect(isInBorder('C:\\repo\\airlocks\\x.ts', WINDOWS_ROOT, found)).toBe(true);
    expect(isInBorder('C:\\repo\\src\\x.ts', WINDOWS_ROOT, found)).toBe(false);
  });

  it('[AB-15][regression] a tsconfig.json that starts with a byte order mark is read, and its rootDir gives the border (valid)', () => {
    expect(borderFor(at('marked', 'lib/memo.ts'), root, NO_DIRS)).toStrictEqual({
      borders: ['marked/lib/airlocks'],
    });
  });
});
