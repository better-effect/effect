import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_EDGE_DIRS, isEdgeFile, isEdgeImport, matchesModule } from '../../src/kit/edges.ts';
import { configs, PLUGIN_PREFIX } from '../../src/presets.ts';
import { DEFAULT_AIRLOCK_DIRS as NESTED_RUN_DIRS } from '../../src/rules/no-nested-run.ts';
import { DEFAULT_AIRLOCK_DIRS as RAW_CALL_DIRS } from '../../src/rules/no-raw-library-call.ts';
import { DEFAULT_RECIPE_DIRS } from '../../src/rules/no-unmapped-failure.ts';

describe('defaults', () => {
  it('[EDG-01][regression] accepts the plural edge folder and rejects the singular one', () => {
    expect(isEdgeFile('src/airlocks/send.ts', '/repo', DEFAULT_EDGE_DIRS)).toBe(true);
    expect(isEdgeFile('src/airlock/send.ts', '/repo', DEFAULT_EDGE_DIRS)).toBe(false);
  });

  it('[EDG-15] shares one frozen default folder list with the rules and the preset', () => {
    expect(Object.isFrozen(DEFAULT_EDGE_DIRS)).toBe(true);
    expect(NESTED_RUN_DIRS).toBe(DEFAULT_EDGE_DIRS);
    expect(RAW_CALL_DIRS).toBe(DEFAULT_EDGE_DIRS);
    expect(DEFAULT_RECIPE_DIRS).toBe(DEFAULT_EDGE_DIRS);
    const options: unknown = configs.strict[0]?.rules[`${PLUGIN_PREFIX}/airlock-at-edges`]?.[1];
    assert(typeof options === 'object' && options !== null && 'airlockDirs' in options);
    expect(options.airlockDirs).toBe(DEFAULT_EDGE_DIRS);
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
