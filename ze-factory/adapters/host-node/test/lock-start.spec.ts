import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import { StateError } from '@better-effect/zf-model';
import type { Result } from '@better-effect/kernel';
import { directorFiles } from '../src/director-files.ts';
import { processStartOf } from '../src/airlocks/process-start.ts';
import { startOfPid } from '../src/process-start.ts';

const SLOW_PS_MS = 15_000;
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

  it('[ADLK-06] only the store which acquired a lock may release it even with the same pid and start (valid, invalid)', async () => {
    const owner = filesOf(FIRST_PID).state;
    expect(valueOf(await runOp(owner.lock()))).toBe('locked');
    const other = filesOf(FIRST_PID).state;
    expect(valueOf(await runOp(other.lock()))).toStrictEqual({ pid: FIRST_PID });
    valueOf(await runOp(other.unlock()));
    expect(readFileSync(lockFile(), 'utf8')).toBe(`${String(FIRST_PID)} ${FIRST_START}`);
    valueOf(await runOp(owner.unlock()));
    expect(valueOf(await runOp(other.lock()))).toBe('locked');
    valueOf(await runOp(owner.unlock()));
    expect(valueOf(await runOp(other.holder()))).toBe(FIRST_PID);
  });

  it('[ADLK-08] cleanup fails and preserves an in-place replacement with a different start time (exceptional)', async () => {
    const owner = filesOf(FIRST_PID).state;
    expect(valueOf(await runOp(owner.lock()))).toBe('locked');
    const replacement = `${String(FIRST_PID)} ${OTHER_START}`;
    writeFileSync(lockFile(), replacement);
    const result = await runOp(owner.unlock());
    expect(result.kind).toBe('failure');
    if (result.kind === 'failure') expect(result.error).toBeInstanceOf(StateError);
    expect(readFileSync(lockFile(), 'utf8')).toBe(replacement);
  });

  it('[ADLK-09] cleanup fails and preserves a new lock even when the text matches (exceptional)', async () => {
    const owner = filesOf(FIRST_PID).state;
    expect(valueOf(await runOp(owner.lock()))).toBe('locked');
    renameSync(lockFile(), path.join(folder, 'original'));
    const next = filesOf(FIRST_PID).state;
    expect(valueOf(await runOp(next.lock()))).toBe('locked');
    expect((await runOp(owner.unlock())).kind).toBe('failure');
    expect(valueOf(await runOp(next.holder()))).toBe(FIRST_PID);
  });

  it('[ADLK-10] interruption during tidy leaves the claim available to cleanup under a fresh context (exceptional)', async () => {
    const cancel = cancellation();
    const home = path.dirname(lockFile());
    mkdirSync(home);
    writeFileSync(path.join(home, 'state.json.tmp-5151-abcd'), 'old');
    const owner = directorFiles({
      home,
      commonDir: folder,
      scratchFolder: 'scratch',
      pid: FIRST_PID,
      isAlive: (pid) => {
        if (pid === SECOND_PID) cancel.abort();
        return false;
      },
    }).state;
    expect((await runOp(owner.lock(), {}, { signal: cancel.signal })).kind).toBe('aborted');
    expect(existsSync(lockFile())).toBe(true);
    valueOf(await runOp(owner.unlock()));
    expect(existsSync(lockFile())).toBe(false);
  });

  it('[ADLK-11] a missing owned lock fails release (exceptional)', async () => {
    const owner = filesOf(FIRST_PID).state;
    expect(valueOf(await runOp(owner.lock()))).toBe('locked');
    rmSync(lockFile());
    expect((await runOp(owner.unlock())).kind).toBe('failure');
  });

  it('[ADLK-07] the real reader gives the start time of this process and nothing for a pid that does not exist (valid, invalid)', () => {
    const own = processStartOf(process.pid, SLOW_PS_MS);
    expect(own.kind === 'ok' ? own.value : '').toMatch(/\d{2}:\d{2}:\d{2} \d{4}$/u);
    expect(processStartOf(process.pid, SLOW_PS_MS)).toStrictEqual(own);
    expect(processStartOf(999_999, SLOW_PS_MS)).toStrictEqual({ kind: 'ok', value: undefined });
    expect(startOfPid(999_999)).toBeUndefined();
    expect(processStartOf(process.pid).kind).toBe('ok');
  });
});
