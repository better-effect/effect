import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { directorFiles } from '../src/airlocks/files.ts';
import { processStartOf } from '../src/airlocks/process-start.ts';
import { startOfPid } from '../src/process-start.ts';
import { until } from './exec-kit.ts';

const FIRST_PID = 4242;
const SECOND_PID = 5151;
const FIRST_START = 'Tue Dec 22 10:00:00 2026';
const OTHER_START = 'Wed Dec 23 08:30:00 2026';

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

  it('[ADLK-07] the real reader gives the start time of this process and nothing for a pid that does not exist (valid, invalid)', async () => {
    const answers = new Set<string>();
    let answered = 0;
    const askTwice = (): boolean => {
      const start = startOfPid(process.pid);
      if (start !== undefined) {
        answers.add(start);
        answered += 1;
      }
      return answered >= 2;
    };
    expect(await until(askTwice)).toBe(true);
    expect(answers.size).toBe(1);
    expect(startOfPid(999_999)).toBeUndefined();
    expect(processStartOf(process.pid).kind).toBe('ok');
  });
});
