import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { guardIsStale, TAKE_GUARD_MAX_AGE_MS, takeStale } from '../src/stale-take.ts';
import { directorFiles } from '../src/airlocks/files.ts';

const PID = 4242;
const DEAD = 999_999;
const STARTERS = [7001, 7002, 7003];
const ROUNDS = 25;
const alive = (pid: number): boolean => pid !== DEAD;

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

describe('stale take: unit tests generated from this BDD description: Given a file that a taker judged stale, When the taker holds the take guard and reads the file again, Then a file that still holds the stale text is removed and a taker is free to claim, a live file that another starter made is never moved, and of three starters at one stale lock exactly one holds the lock', () => {
  let folder = '';
  let file = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'zf-stale-'));
    file = path.join(folder, 'lock');
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[ADF-16] a file that holds the text that was judged stale is removed, and the taker is free to claim, with no guard file left (valid)', async () => {
    writeFileSync(file, '999999');
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive)))).toBe('free');
    expect(readdirSync(folder)).toStrictEqual([]);
  });

  it('[ADF-17] a live file that another runner made after the stale read is never moved: same inode, same text, and the taker holds (exceptional)', async () => {
    writeFileSync(file, '1234');
    const before = statSync(file).ino;
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive)))).toBe('held');
    expect(readFileSync(file, 'utf8')).toBe('1234');
    expect(statSync(file).ino).toBe(before);
    expect(readdirSync(folder)).toStrictEqual(['lock']);
  });

  it('[ADF-101] a file that is gone before the take gives free and creates nothing, so the taker claims (invalid)', async () => {
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive)))).toBe('free');
    expect(readdirSync(folder)).toStrictEqual([]);
  });

  it('[ADF-102] a guard that a live taker holds gives held and leaves the file and the guard alone (exceptional)', async () => {
    writeFileSync(file, '999999');
    writeFileSync(`${file}.taking`, '7001');
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive)))).toBe('held');
    expect(readFileSync(file, 'utf8')).toBe('999999');
    expect(readFileSync(`${file}.taking`, 'utf8')).toBe('7001');
  });

  it('[ADF-99] a guard of a dead taker is removed, this taker holds, and the next take is free (exceptional)', async () => {
    writeFileSync(file, '999999');
    writeFileSync(`${file}.taking`, String(DEAD));
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive)))).toBe('held');
    expect(existsSync(`${file}.taking`)).toBe(false);
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive)))).toBe('free');
  });

  it('[ADF-100] three starters at one stale lock end with exactly one holder, and the lock file names it, in every round (exceptional)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const home = path.join(folder, `home-${String(round)}`);
      mkdirSync(home);
      writeFileSync(path.join(home, 'director.lock'), String(DEAD));
      const results = await Promise.all(
        STARTERS.map(async (pid) =>
          runOp(
            directorFiles({
              home,
              commonDir: path.join(home, '.git'),
              scratchFolder: 'scratch',
              pid,
              isAlive: alive,
            }).state.lock(),
          ),
        ),
      );
      const winners = results.flatMap((result, at) =>
        valueOf(result) === 'locked' ? [STARTERS[at]] : [],
      );
      expect(winners).toHaveLength(1);
      expect(readFileSync(path.join(home, 'director.lock'), 'utf8').trim()).toBe(
        String(winners[0]),
      );
    }
  });

  const guardFile = (): string => `${file}.taking`;
  const START = 'Tue Dec 22 10:00:00 2026';
  const sameStart = (): string => START;
  const old = (target: string): void => {
    const at = new Date(Date.now() - TAKE_GUARD_MAX_AGE_MS - 5000);
    utimesSync(target, at, at);
  };

  it('[ADF-103] a guard of a live pid with another start time is a reused pid: it is removed, and the next take is free (invalid)', async () => {
    writeFileSync(file, '999999');
    writeFileSync(guardFile(), `7001 ${START}`);
    const startOf = (pid: number): string | undefined =>
      pid === 7001 ? 'Wed Dec 23 08:30:00 2026' : START;
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive, startOf)))).toBe('held');
    expect(existsSync(guardFile())).toBe(false);
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive, startOf)))).toBe('free');
  });

  it('[ADF-104] a guard of a live pid with the same start time and a fresh change time is kept (valid)', async () => {
    writeFileSync(file, '999999');
    writeFileSync(guardFile(), `7001 ${START}`);
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive, sameStart)))).toBe('held');
    expect(readFileSync(guardFile(), 'utf8')).toBe(`7001 ${START}`);
  });

  it('[ADF-108] [regression] a guard whose start is a date of the old form is kept for its live pid when the reader now gives start ticks, and a guard with other start ticks is a reused pid (exceptional, invalid)', async () => {
    writeFileSync(file, '999999');
    writeFileSync(guardFile(), `7001 ${START}`);
    const ticks = (): string => 'proc:4695948:boot-a';
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive, ticks)))).toBe('held');
    expect(readFileSync(guardFile(), 'utf8')).toBe(`7001 ${START}`);
    writeFileSync(guardFile(), '7001 proc:4695000:boot-a');
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive, ticks)))).toBe('held');
    expect(existsSync(guardFile())).toBe(false);
  });

  it('[ADF-105] a guard older than the guard limit is removed although its pid is alive with the same start time (exceptional)', async () => {
    writeFileSync(file, '999999');
    writeFileSync(guardFile(), `7001 ${START}`);
    old(guardFile());
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive, sameStart)))).toBe('held');
    expect(existsSync(guardFile())).toBe(false);
    expect(valueOf(await runOp(takeStale(file, '999999', PID, alive, sameStart)))).toBe('free');
  });

  it('[ADF-106] a guard with no readable pid is stale, a bare pid guard of the old form is read by its pid, and a missing guard is stale for a tidy that raced (invalid, exceptional)', async () => {
    writeFileSync(guardFile(), 'garbage');
    expect(valueOf(await runOp(guardIsStale(guardFile(), alive, sameStart)))).toBe(true);
    writeFileSync(guardFile(), '7001');
    expect(valueOf(await runOp(guardIsStale(guardFile(), alive, sameStart)))).toBe(false);
    writeFileSync(guardFile(), String(DEAD));
    expect(valueOf(await runOp(guardIsStale(guardFile(), alive, sameStart)))).toBe(true);
    rmSync(guardFile());
    expect(valueOf(await runOp(guardIsStale(guardFile(), alive, sameStart)))).toBe(true);
  });

  it('[ADF-107] the startup tidy removes a guard of a dead pid, of a reused pid and an old one from the home, and keeps a fresh guard of a live taker (valid, invalid)', async () => {
    const home = path.join(folder, 'home');
    mkdirSync(home);
    const dead = path.join(home, 'a.lock.taking');
    const reused = path.join(home, 'b.lock.taking');
    const aged = path.join(home, 'c.lock.taking');
    const fresh = path.join(home, 'd.lock.taking');
    writeFileSync(dead, String(DEAD));
    writeFileSync(reused, `7001 ${START}`);
    writeFileSync(aged, `7002 ${START}`);
    writeFileSync(fresh, `7003 ${START}`);
    old(aged);
    const files = directorFiles({
      home,
      commonDir: path.join(home, '.git'),
      scratchFolder: 'scratch',
      pid: PID,
      isAlive: alive,
      startOf: (pid) => (pid === 7001 ? 'Wed Dec 23 08:30:00 2026' : START),
    });
    expect(valueOf(await runOp(files.state.lock()))).toBe('locked');
    expect(readdirSync(home).filter((name) => name.endsWith('.taking'))).toStrictEqual([
      'd.lock.taking',
    ]);
  });
});
