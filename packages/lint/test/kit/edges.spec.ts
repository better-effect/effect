import { describe, expect, it } from '@rstest/core';
import { DEFAULT_EDGE_DIRS, isEdgeFile, isEdgeImport, matchesModule } from '../../src/kit/edges.ts';

describe('defaults', () => {
  it('[EDG-01] names the edge directory', () => {
    expect(DEFAULT_EDGE_DIRS).toStrictEqual(['airlocks']);
  });

  it('[ACL-12] kit/edges exports DEFAULT_EDGE_DIRS and isEdgeFile and no hard-deadline list', async () => {
    const names = Object.keys(await import('../../src/kit/edges.ts'));
    expect(names).toContain('DEFAULT_EDGE_DIRS');
    expect(names).toContain('isEdgeFile');
    expect(names.filter((name) => name.includes('HARD_DEADLINE'))).toStrictEqual([]);
  });
});

describe('isEdgeFile', () => {
  const dirs = DEFAULT_EDGE_DIRS;

  it('[EDG-02] is true inside an edge directory', () => {
    expect(isEdgeFile('/repo/airlocks/x.ts', '/repo', dirs)).toBe(true);
  });

  it('[EDG-03] is true for a nested monorepo path', () => {
    expect(isEdgeFile('/repo/packages/app/airlocks/x.ts', '/repo', dirs)).toBe(true);
    expect(isEdgeFile('packages/app/airlocks/x.ts', '/repo', dirs)).toBe(true);
  });

  it('[EDG-04] matches a multi-segment directory sequence', () => {
    expect(isEdgeFile('airlocks/lambda/a.ts', '/repo', ['airlocks/lambda'])).toBe(true);
    expect(isEdgeFile('airlocks/other/a.ts', '/repo', ['airlocks/lambda'])).toBe(false);
  });

  it('[EDG-05] handles Windows separators', () => {
    expect(isEdgeFile('C:\\repo\\airlocks\\x.ts', 'C:\\repo', dirs)).toBe(true);
  });

  it('[EDG-06] requires a whole directory segment', () => {
    expect(isEdgeFile('src/airlocks.ts', '/repo', dirs)).toBe(false);
    expect(isEdgeFile('src/my-airlocks/x.ts', '/repo', dirs)).toBe(false);
  });

  it('[EDG-07] ignores path segments above the project root', () => {
    expect(isEdgeFile('/home/airlocks/proj/src/a.ts', '/home/airlocks/proj', dirs)).toBe(false);
  });

  it('[EDG-08] is false when no directory is configured', () => {
    expect(isEdgeFile('/repo/airlocks/x.ts', '/repo', [])).toBe(false);
  });
});

describe('matchesModule', () => {
  const modules = ['airlocks/lambda'];

  it('[EDG-09] ignores the extension', () => {
    for (const file of [
      'airlocks/lambda.ts',
      'airlocks/lambda.js',
      'airlocks/lambda.mts',
      'airlocks/lambda',
    ]) {
      expect(matchesModule(file, '/repo', modules)).toBe(true);
    }
  });

  it('[EDG-10] rejects other paths', () => {
    for (const file of [
      'airlocks/lambda/index.ts',
      'airlocks/lambdas.ts',
      'src/airlocks/lambda.ts',
    ]) {
      expect(matchesModule(file, '/repo', modules)).toBe(false);
    }
  });

  it('[EDG-11] resolves an absolute file name against cwd', () => {
    expect(matchesModule('/repo/airlocks/main.ts', '/repo', ['airlocks/main'])).toBe(true);
  });

  it('[EDG-12] is false for an empty module list', () => {
    expect(matchesModule('airlocks/main.ts', '/repo', [])).toBe(false);
  });
});

describe('isEdgeImport', () => {
  it('[EDG-13] is true for relative and alias specifiers with an edge segment', () => {
    for (const source of [
      '../airlocks/x.ts',
      './airlocks',
      '@app/airlocks/x',
      '../../airlocks/lambda.js',
    ]) {
      expect(isEdgeImport(source, DEFAULT_EDGE_DIRS)).toBe(true);
    }
  });

  it('[EDG-14] is false otherwise', () => {
    for (const source of ['airlocks-extra', './my-airlocks/x', 'react', '']) {
      expect(isEdgeImport(source, DEFAULT_EDGE_DIRS)).toBe(false);
    }
  });
});
