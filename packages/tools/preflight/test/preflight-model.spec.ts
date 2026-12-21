import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
  runInOrder,
  secondsOf,
  tailOf,
} from '../src/preflight-model.ts';
import { main } from '../src/main.ts';

const SETTINGS = { cacheDir: '.nx/cache', gitDirName: '.git' };
const COMMON_DIR = '/work/effect/.git';
const ROOT = '/work/effect/.claude/worktrees/issue-1';

describe('preflight model: unit tests generated from this BDD description: Given the groups of a preflight config, When the preflight runs them in one worktree, Then each group runs after the one before it ended, a failed group does not stop the next one, a group that cannot start ends the run, the results keep the order of the config, and the report lines, the tails and the exit code stay as they were', () => {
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

  it('[PF-15] a second group starts only after the first group ended, and the results keep the order of the groups (valid)', async () => {
    const events: string[] = [];
    const slow = async (name: string): Promise<string> => {
      events.push(`start ${name}`);
      for (let tick = 0; tick < (name === 'a' ? 20 : 1); tick += 1) await Promise.resolve();
      events.push(`end ${name}`);
      return name;
    };
    const results = await runInOrder(['a', 'b', 'c'], slow);
    expect(results).toStrictEqual(['a', 'b', 'c']);
    expect(events).toStrictEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });

  it('[PF-16] a group that fails does not stop the groups after it, so the report names every failure (invalid)', async () => {
    const seen: string[] = [];
    const results = await runInOrder(['a', 'b', 'c'], async (name) => {
      seen.push(name);
      return Promise.resolve({ name, code: name === 'a' ? 1 : 0, seconds: 0 });
    });
    expect(seen).toStrictEqual(['a', 'b', 'c']);
    expect(exitCodeOf(results)).toBe(1);
  });

  it('[PF-17] no group means no result and no call (valid)', async () => {
    let calls = 0;
    const results = await runInOrder([], async () => {
      calls += 1;
      return Promise.resolve(0);
    });
    expect(results).toStrictEqual([]);
    expect(calls).toBe(0);
  });

  it('[PF-18] a runner that rejects ends the run at once and no later group starts (exceptional)', async () => {
    const started: string[] = [];
    await expect(
      runInOrder(['a', 'b', 'c'], async (name) => {
        started.push(name);
        return name === 'b' ? Promise.reject(new Error('spawn failed')) : Promise.resolve(name);
      }),
    ).rejects.toThrow('spawn failed');
    expect(started).toStrictEqual(['a', 'b']);
  });

  it('[PF-19] the real preflight starts the second group only after the first group exited, even when the first one is slower (valid)', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'preflight-order-'));
    const trace = path.join(root, 'trace.txt');
    const script = (name: string, waitMs: number): readonly string[] => [
      '-e',
      `const fs=require('fs');fs.appendFileSync(${JSON.stringify(trace)},'start ${name}\\n');setTimeout(()=>{fs.appendFileSync(${JSON.stringify(trace)},'end ${name}\\n');},${String(waitMs)});`,
    ];
    try {
      const code = await main(root, {
        cacheDir: '.nx/cache',
        logDir: 'logs',
        gitDirName: '.git',
        groups: [
          { name: 'first', command: 'node', args: script('first', 300), env: {} },
          { name: 'second', command: 'node', args: script('second', 1), env: {} },
        ],
      });
      expect(code).toBe(0);
      expect(readFileSync(trace, 'utf8')).toBe(
        'start first\nend first\nstart second\nend second\n',
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('[PF-20] the real preflight runs the next group after a failed one, and a command that does not exist fails its group only (invalid, exceptional)', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'preflight-fail-'));
    try {
      const code = await main(root, {
        cacheDir: '.nx/cache',
        logDir: 'logs',
        gitDirName: '.git',
        groups: [
          { name: 'missing', command: 'no-such-command-for-preflight', args: [], env: {} },
          { name: 'bad', command: 'node', args: ['-e', 'process.exit(3)'], env: {} },
          { name: 'good', command: 'node', args: ['-e', ''], env: {} },
        ],
      });
      expect(code).toBe(1);
      expect(readFileSync(path.join(root, 'logs', 'good.log'), 'utf8')).toBe('');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
