import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  cacheDirOf,
  DAEMON_OFF,
  DEFAULT_BASE,
  exitCodeOf,
  logFileOf,
  mainCloneOf,
  preflightEnv,
  preflightGroups,
  resultLine,
  secondsOf,
  tailOf,
} from '../preflight-model.ts';

const COMMON_DIR = '/work/effect/.git';
const ROOT = '/work/effect/.claude/worktrees/issue-1';

describe('preflight model', () => {
  it('[PF-01] derives the shared cache folder from the main clone git folder', () => {
    expect(mainCloneOf(`${COMMON_DIR}\n`)).toBe('/work/effect');
    expect(cacheDirOf(COMMON_DIR)).toBe(path.join('/work/effect', '.nx', 'cache'));
  });

  it('[PF-02] gives no cache folder for an empty, relative or bare git folder', () => {
    expect(cacheDirOf('')).toBeUndefined();
    expect(cacheDirOf('   \n')).toBeUndefined();
    expect(cacheDirOf('.git')).toBeUndefined();
    expect(cacheDirOf('/work/effect.git')).toBeUndefined();
  });

  it('[PF-03] lists the four command groups and never skips the Nx cache', () => {
    const groups = preflightGroups();
    expect(groups.map((group) => group.name)).toEqual([
      'build-lint',
      'affected',
      'repository',
      'no-stubs',
    ]);
    for (const group of groups) {
      expect(group.command).toBe('pnpm');
      expect(group.args).not.toContain('--skip-nx-cache');
      expect(group.args[0]).toBe('nx');
    }
  });

  it('[PF-04] compares the affected projects with the default base or a given one', () => {
    const affected = (base?: string) =>
      preflightGroups(base).find((group) => group.name === 'affected')?.args ?? [];
    expect(affected()).toContain(`--base=${DEFAULT_BASE}`);
    expect(affected('origin/dev')).toContain('--base=origin/dev');
    expect(affected()).toContain('lint,typecheck,test,e2e,build,size,dist-scan,api-report');
  });

  it('[PF-05] runs the stub check in error mode only', () => {
    const groups = preflightGroups();
    expect(groups.find((group) => group.name === 'no-stubs')?.env).toEqual({ STUBS: 'error' });
    const others = groups.filter((group) => group.name !== 'no-stubs');
    expect(others.every((group) => group.env['STUBS'] === undefined)).toBe(true);
  });

  it('[PF-06] turns the daemon off and pins the workspace root', () => {
    const made = preflightEnv({ PATH: '/bin', NX_DAEMON: 'true' }, { root: ROOT, cacheDir: '/c' });
    expect(made['NX_DAEMON']).toBe(DAEMON_OFF);
    expect(made['NX_WORKSPACE_ROOT_PATH']).toBe(ROOT);
    expect(made['PATH']).toBe('/bin');
  });

  it('[PF-07] keeps a cache folder the caller already set', () => {
    const kept = preflightEnv({ NX_CACHE_DIRECTORY: '/mine' }, { root: ROOT, cacheDir: '/c' });
    expect(kept['NX_CACHE_DIRECTORY']).toBe('/mine');
    const blank = preflightEnv({ NX_CACHE_DIRECTORY: '' }, { root: ROOT, cacheDir: '/c' });
    expect(blank['NX_CACHE_DIRECTORY']).toBe('/c');
  });

  it('[PF-08] sets no cache folder when none is known', () => {
    const made = preflightEnv({}, { root: ROOT, cacheDir: undefined });
    expect(Object.hasOwn(made, 'NX_CACHE_DIRECTORY')).toBe(false);
  });

  it('[PF-09] names the log file after the group', () => {
    expect(logFileOf('/logs', 'affected')).toBe(path.join('/logs', 'affected.log'));
  });

  it('[PF-10] prints one line per group with seconds and the outcome', () => {
    expect(resultLine({ name: 'affected', code: 0, seconds: 12.34 })).toMatch(
      /^affected\s+12\.3s\s+ok$/,
    );
    expect(resultLine({ name: 'no-stubs', code: 2, seconds: 0.5 })).toMatch(
      /^no-stubs\s+0\.5s\s+FAIL$/,
    );
  });

  it('[PF-11] never reports negative seconds when the clock moves back', () => {
    expect(secondsOf(1500, 3000)).toBe(1.5);
    expect(secondsOf(3000, 1500)).toBe(0);
  });

  it('[PF-12] keeps only the last lines of a log', () => {
    expect(tailOf('a\nb\nc\nd\n', 2)).toBe('c\nd');
    expect(tailOf('a\nb', 5)).toBe('a\nb');
  });

  it('[PF-13] returns an empty tail for an empty log or a bad line count', () => {
    expect(tailOf('', 3)).toBe('');
    expect(tailOf('a\nb', 0)).toBe('');
    expect(tailOf('a\nb', -1)).toBe('');
    expect(tailOf('a\nb', 1.5)).toBe('');
  });

  it('[PF-14] exits non-zero when any group fails', () => {
    const ok = { name: 'a', code: 0, seconds: 1 };
    expect(exitCodeOf([ok, ok])).toBe(0);
    expect(exitCodeOf([ok, { name: 'b', code: 3, seconds: 1 }])).toBe(1);
    expect(exitCodeOf([])).toBe(0);
  });
});
