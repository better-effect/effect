import { describe, expect, it } from '@rstest/core';
import { DEFAULT_EDGE_DIRS, isEdgeFile, isEdgeImport, matchesModule } from '../../src/kit/edges.ts';

describe('defaults', () => {
  it('names the edge directory', () => {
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

  it('is true inside an edge directory', () => {
    expect(isEdgeFile('/repo/airlocks/x.ts', '/repo', dirs)).toBe(true);
  });

  it('is true for a nested monorepo path', () => {
    expect(isEdgeFile('/repo/packages/app/airlocks/x.ts', '/repo', dirs)).toBe(true);
    expect(isEdgeFile('packages/app/airlocks/x.ts', '/repo', dirs)).toBe(true);
  });

  it('matches a multi-segment directory sequence', () => {
    expect(isEdgeFile('airlocks/lambda/a.ts', '/repo', ['airlocks/lambda'])).toBe(true);
    expect(isEdgeFile('airlocks/other/a.ts', '/repo', ['airlocks/lambda'])).toBe(false);
  });

  it('handles Windows separators', () => {
    expect(isEdgeFile('C:\\repo\\airlocks\\x.ts', 'C:\\repo', dirs)).toBe(true);
  });

  it('requires a whole directory segment', () => {
    expect(isEdgeFile('src/airlocks.ts', '/repo', dirs)).toBe(false);
    expect(isEdgeFile('src/my-airlocks/x.ts', '/repo', dirs)).toBe(false);
  });

  it('ignores path segments above the project root', () => {
    expect(isEdgeFile('/home/airlocks/proj/src/a.ts', '/home/airlocks/proj', dirs)).toBe(false);
  });

  it('is false when no directory is configured', () => {
    expect(isEdgeFile('/repo/airlocks/x.ts', '/repo', [])).toBe(false);
  });
});

describe('matchesModule', () => {
  const modules = ['airlocks/lambda'];

  it('ignores the extension', () => {
    for (const file of [
      'airlocks/lambda.ts',
      'airlocks/lambda.js',
      'airlocks/lambda.mts',
      'airlocks/lambda',
    ]) {
      expect(matchesModule(file, '/repo', modules)).toBe(true);
    }
  });

  it('rejects other paths', () => {
    for (const file of [
      'airlocks/lambda/index.ts',
      'airlocks/lambdas.ts',
      'src/airlocks/lambda.ts',
    ]) {
      expect(matchesModule(file, '/repo', modules)).toBe(false);
    }
  });

  it('resolves an absolute file name against cwd', () => {
    expect(matchesModule('/repo/airlocks/main.ts', '/repo', ['airlocks/main'])).toBe(true);
  });

  it('is false for an empty module list', () => {
    expect(matchesModule('airlocks/main.ts', '/repo', [])).toBe(false);
  });
});

describe('isEdgeImport', () => {
  it('is true for relative and alias specifiers with an edge segment', () => {
    for (const source of [
      '../airlocks/x.ts',
      './airlocks',
      '@app/airlocks/x',
      '../../airlocks/lambda.js',
    ]) {
      expect(isEdgeImport(source, DEFAULT_EDGE_DIRS)).toBe(true);
    }
  });

  it('is false otherwise', () => {
    for (const source of ['airlocks-extra', './my-airlocks/x', 'react', '']) {
      expect(isEdgeImport(source, DEFAULT_EDGE_DIRS)).toBe(false);
    }
  });
});
