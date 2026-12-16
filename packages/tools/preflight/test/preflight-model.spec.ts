import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  cacheDirOf,
  DAEMON_OFF,
  exitCodeOf,
  logFileOf,
  mainCloneOf,
  preflightEnv,
  resultLine,
  secondsOf,
  tailOf,
} from '../src/preflight-model.ts';

const SETTINGS = { cacheDir: '.nx/cache', gitDirName: '.git' };
const COMMON_DIR = '/work/effect/.git';
const ROOT = '/work/effect/.claude/worktrees/issue-1';

describe('preflight model', () => {
  it('[PF-01] derives the shared cache folder from the main clone git folder', () => {
    expect(mainCloneOf(`${COMMON_DIR}\n`, SETTINGS.gitDirName)).toBe('/work/effect');
    expect(cacheDirOf(COMMON_DIR, SETTINGS)).toBe(path.join('/work/effect', '.nx', 'cache'));
  });

  it('[PF-02] gives no cache folder for an empty, relative or bare git folder', () => {
    expect(cacheDirOf('', SETTINGS)).toBeUndefined();
    expect(cacheDirOf('   \n', SETTINGS)).toBeUndefined();
    expect(cacheDirOf('.git', SETTINGS)).toBeUndefined();
    expect(cacheDirOf('/work/effect.git', SETTINGS)).toBeUndefined();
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
