import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { ok, run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { directorFiles } from '../src/airlocks/files.ts';
import { processStartOf } from '../src/airlocks/process-start.ts';
import { sameProcess, ticksOfStat, ticksStartOf } from '../src/pid-text.ts';
import { startOfPid } from '../src/process-start.ts';

const SLOW_PS_MS = 15_000;
const FIRST_PID = 4242;
const SECOND_PID = 5151;
const FIRST_START = 'Tue Dec 22 10:00:00 2026';
const OTHER_START = 'Wed Dec 23 08:30:00 2026';
const BOOT = '5e5978f0-6a92-41f7-aaad-1f39d1b1f6bc';
const TICKS_START = `proc:4695948:${BOOT}`;
const STAT =
  '4242 (node) R 3941254 3941254 3941254 34820 3941254 4194304 105 0 0 0 0 0 0 0 20 0 1 0 4695948 3354624 434 18446744073709551615 1 1 0 0 0 0 0 0 0 0 0 0 17 8 0 0 0 0 0 0 0 0 0 0 0 0 0';

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

describe('lock with start time: unit tests generated from this BDD description: Given a home folder with a lock file, a liveness check and a reader of the start time of a pid, When a second runner takes the lock, Then the same pid with the same start time is held, the same pid with another start time is a reused pid and stale, a lock of the old form keeps the pid rule, and a reader that fails keeps the pid rule', () => {
  let folder = '';
  let starts = new Map<number, string>();
  let alive: number[] = [];

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-lock-'));
    starts = new Map<number, string>([[FIRST_PID, FIRST_START]]);
    alive = [FIRST_PID, SECOND_PID];
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const filesOf = (pid: number, withStart = true) =>
    directorFiles({
      home: path.join(folder, 'home'),
      commonDir: path.join(folder, 'common'),
      scratchFolder: 'scratch',
      pid,
      isAlive: (candidate) => alive.includes(candidate),
      ...(withStart ? { startOf: (candidate: number) => starts.get(candidate) } : {}),
    });

  const lockFile = (): string => path.join(folder, 'home', 'director.lock');

  it('[ADLK-01] the lock text is the pid and the start time, and the same pid with the same start is held (valid)', async () => {
    expect(valueOf(await runOp(filesOf(FIRST_PID).state.lock()))).toBe('locked');
    expect(readFileSync(lockFile(), 'utf8')).toBe(`${String(FIRST_PID)} ${FIRST_START}`);
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toStrictEqual({
      pid: FIRST_PID,
    });
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.holder()))).toBe(FIRST_PID);
  });

  it('[ADLK-02] the same pid with another start time is a reused pid: the lock is stale and the next start takes it (invalid)', async () => {
    await runOp(filesOf(FIRST_PID).state.lock());
    starts.set(FIRST_PID, OTHER_START);
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.holder()))).toBeUndefined();
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toBe('locked');
    expect(readFileSync(lockFile(), 'utf8')).toBe(String(SECOND_PID));
  });

  it('[ADLK-03] a lock of the old form, a pid alone, behaves as today: held while the pid lives (invalid)', async () => {
    await runOp(filesOf(FIRST_PID, false).state.lock());
    expect(readFileSync(lockFile(), 'utf8')).toBe(String(FIRST_PID));
    starts.set(FIRST_PID, OTHER_START);
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toStrictEqual({
      pid: FIRST_PID,
    });
    alive = [SECOND_PID];
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toBe('locked');
  });

  it('[ADLK-04] a reader of the start time that fails keeps the pid rule: a live pid holds the lock (exceptional)', async () => {
    await runOp(filesOf(FIRST_PID).state.lock());
    starts.delete(FIRST_PID);
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toStrictEqual({
      pid: FIRST_PID,
    });
  });

  it('[ADLK-05] a dead pid is stale whatever its start time says, and an unreadable lock text is stale (exceptional)', async () => {
    await runOp(filesOf(FIRST_PID).state.lock());
    alive = [SECOND_PID];
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toBe('locked');
    writeFileSync(lockFile(), 'garbage');
    alive = [FIRST_PID, SECOND_PID];
    expect(valueOf(await runOp(filesOf(FIRST_PID).state.lock()))).toBe('locked');
  });

  it('[ADLK-06] unlock removes the lock of the own pid only, also when the text holds a start time (valid, invalid)', async () => {
    await runOp(filesOf(FIRST_PID).state.lock());
    await runOp(filesOf(SECOND_PID).state.unlock());
    expect(readFileSync(lockFile(), 'utf8')).toBe(`${String(FIRST_PID)} ${FIRST_START}`);
    await runOp(filesOf(FIRST_PID).state.unlock());
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.holder()))).toBeUndefined();
  });

  it('[ADLK-07] the real reader gives the start time of this process and nothing for a pid that does not exist (valid, invalid)', () => {
    const noProc = path.join(folder, 'no-proc');
    const own = processStartOf(process.pid, SLOW_PS_MS, noProc);
    expect(own.kind === 'ok' ? own.value : '').toMatch(/\d{2}:\d{2}:\d{2} \d{4}$/u);
    expect(processStartOf(process.pid, SLOW_PS_MS, noProc)).toStrictEqual(own);
    expect(processStartOf(999_999, SLOW_PS_MS, noProc)).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    const real = startOfPid(process.pid);
    expect(real).toBeDefined();
    expect(real).toBe(startOfPid(process.pid));
    expect(startOfPid(999_999)).toBeUndefined();
    expect(processStartOf(process.pid).kind).toBe('ok');
  });

  it('[ADLK-08] [regression] a lock whose start is a date of the old form is held by its live pid when the reader now gives start ticks, so a clock correction or a new runner version takes no live lock (exceptional)', async () => {
    await runOp(filesOf(FIRST_PID).state.lock());
    expect(readFileSync(lockFile(), 'utf8')).toBe(`${String(FIRST_PID)} ${FIRST_START}`);
    starts.set(FIRST_PID, TICKS_START);
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.holder()))).toBe(FIRST_PID);
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toStrictEqual({
      pid: FIRST_PID,
    });
    alive = [SECOND_PID];
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toBe('locked');
  });

  it('[ADLK-09] a lock with start ticks is held while the ticks are the same, and other ticks or another boot are a reused pid (valid, invalid)', async () => {
    starts.set(FIRST_PID, TICKS_START);
    await runOp(filesOf(FIRST_PID).state.lock());
    expect(readFileSync(lockFile(), 'utf8')).toBe(`${String(FIRST_PID)} ${TICKS_START}`);
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.holder()))).toBe(FIRST_PID);
    expect(sameProcess(`7 ${TICKS_START}`, () => `proc:4695949:${BOOT}`)).toBe(false);
    expect(sameProcess(`7 ${TICKS_START}`, () => 'proc:4695948:other-boot')).toBe(false);
    starts.set(FIRST_PID, `proc:4695949:${BOOT}`);
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.holder()))).toBeUndefined();
    expect(valueOf(await runOp(filesOf(SECOND_PID).state.lock()))).toBe('locked');
  });

  it('[ADLK-10] the start ticks are field 22 of the stat text, read after the last bracket, also when the command name holds spaces and brackets (valid, invalid)', () => {
    expect(ticksOfStat(STAT)).toBe('4695948');
    expect(ticksOfStat(STAT.replace('(node)', '(a b) c)'))).toBe('4695948');
    expect(ticksOfStat('no bracket')).toBeUndefined();
    expect(ticksOfStat('1 (node) R 1 2')).toBeUndefined();
    expect(ticksStartOf(STAT, `${BOOT}\n`)).toBe(TICKS_START);
    expect(ticksStartOf(STAT, undefined)).toBe('proc:4695948');
    expect(ticksStartOf(STAT, 'not an id')).toBe('proc:4695948');
    expect(ticksStartOf('garbage', BOOT)).toBeUndefined();
  });

  it('[ADLK-11] the real reader reads the stat file of the pid and never asks ps where a proc folder exists, and asks ps where none exists (valid, exceptional)', () => {
    const proc = path.join(folder, 'proc');
    mkdirSync(path.join(proc, 'self'), { recursive: true });
    mkdirSync(path.join(proc, String(FIRST_PID)), { recursive: true });
    mkdirSync(path.join(proc, 'sys', 'kernel', 'random'), { recursive: true });
    writeFileSync(path.join(proc, 'self', 'stat'), STAT);
    writeFileSync(path.join(proc, String(FIRST_PID), 'stat'), STAT);
    expect(processStartOf(FIRST_PID, SLOW_PS_MS, proc)).toStrictEqual(ok('proc:4695948'));
    writeFileSync(path.join(proc, 'sys', 'kernel', 'random', 'boot_id'), `${BOOT}\n`);
    expect(processStartOf(FIRST_PID, SLOW_PS_MS, proc)).toStrictEqual(ok(TICKS_START));
    expect(processStartOf(process.pid, SLOW_PS_MS, proc)).toStrictEqual(ok(undefined));
    const fromPs = processStartOf(process.pid, SLOW_PS_MS, path.join(folder, 'no-proc'));
    expect(fromPs.kind === 'ok' ? fromPs.value?.startsWith('proc:') : undefined).toBe(false);
    if (existsSync('/proc/self/stat')) expect(startOfPid(process.pid)).toMatch(/^proc:\d+/u);
  });
});
