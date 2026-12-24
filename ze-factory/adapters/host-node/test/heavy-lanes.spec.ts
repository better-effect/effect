import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { fakeClock, run as runOp } from '@better-effect/kernel';
import { isNumber, isString, propertyOf } from '@better-effect/kernel/guards';
import type { Result } from '@better-effect/kernel';
import type { LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fileLanes } from '../src/heavy-lanes.ts';

const OWN_PID = 4242;
const OTHER_PID = 4343;
const DEAD_PID = 999_999;
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const STALE_MS = 2 * MINUTE;
const LIMIT_MS = 10 * STALE_MS;

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function holder(slot = 'one'): LaneHolder {
  return {
    pid: OWN_PID,
    home: '/home/a',
    kind: 'gate',
    slot,
    issue: 7,
    label: 'pnpm preflight',
    since: NOW,
  };
}

describe('file lanes: unit tests generated from this BDD description: Given a lane folder in a temp folder, a width, a pid, a liveness check and a clock, When lanes are taken and released, Then a lane file is made with an exclusive create inside a private folder and holds readable JSON, all lanes held gives nothing, a lane of a dead pid, of an old heartbeat or of an unreadable file is taken over by one atomic rename so that exactly one taker wins, a live holder with a fresh heartbeat keeps its lane, a refresh moves the heartbeat of the own lane only, a release removes only the file that holds its own token, and nothing sends a signal to a process', () => {
  let folder = '';
  let lanesFolder = '';
  let alive: number[] = [];
  let starts = new Map<number, string>();

  beforeEach(() => {
    starts = new Map<number, string>();
    folder = mkdtempSync(path.join(tmpdir(), 'ad-lanes-'));
    lanesFolder = path.join(folder, 'heavy-lanes');
    alive = [OWN_PID, OTHER_PID];
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const lanesOf = (width = 1, pid = OWN_PID, now = NOW) =>
    fileLanes({
      folder: lanesFolder,
      width,
      pid,
      isAlive: (candidate) => alive.includes(candidate),
      startOf: (candidate) => starts.get(candidate),
      clock: fakeClock({ now }),
      staleMs: STALE_MS,
    });

  const take = async (width = 1, pid = OWN_PID, now = NOW): Promise<LaneTaken | undefined> =>
    valueOf(await runOp(lanesOf(width, pid, now).take(holder())));

  const laneFile = (lane: number): string => path.join(lanesFolder, `lane-${String(lane)}.json`);
  const laneRecord = (lane: number): Record<string, unknown> => {
    const parsed: unknown = JSON.parse(readFileSync(laneFile(lane), 'utf8'));
    return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
  };

  it('[HLN-01] a take makes a private folder and a lane file with readable JSON, and a release removes the file (valid)', async () => {
    const taken = await take();
    expect(taken?.lane).toBe(0);
    expect(statSync(lanesFolder).mode & 0o777).toBe(0o700);
    const text = readFileSync(laneFile(0), 'utf8');
    const record = laneRecord(0);
    expect(text).toBe(`${JSON.stringify(record, null, 2)}\n`);
    expect(record).toStrictEqual({
      ...holder(),
      token: propertyOf(record, 'token', isString),
      beat: NOW,
    });
    expect(propertyOf(record, 'token', isString)).toMatch(/^[0-9a-f]{16}$/u);
    if (taken !== undefined) valueOf(await runOp(taken.release()));
    expect(existsSync(laneFile(0))).toBe(false);
  });

  it('[HLN-02] when every lane is held by a live runner the take gives nothing and changes no file, and with a wider width the next lane is taken (invalid, valid)', async () => {
    const first = await take(2, OWN_PID);
    const before = readFileSync(laneFile(0), 'utf8');
    const second = await take(2, OTHER_PID);
    expect([first?.lane, second?.lane]).toStrictEqual([0, 1]);
    expect(await take(2, OWN_PID)).toBeUndefined();
    expect(readFileSync(laneFile(0), 'utf8')).toBe(before);
    expect(propertyOf(laneRecord(1), 'pid', isNumber)).toBe(OTHER_PID);
  });

  it('[HLN-03] a lane whose pid is not alive is taken over and the new file names the new holder (valid)', async () => {
    const dead = { ...holder(), pid: DEAD_PID };
    await take(1, OWN_PID);
    writeFileSync(laneFile(0), JSON.stringify(dead));
    const taken = await take(1, OTHER_PID);
    expect(taken?.lane).toBe(0);
    expect(propertyOf(laneRecord(0), 'pid', isNumber)).toBe(OTHER_PID);
    expect(readdirSync(lanesFolder)).toStrictEqual(['lane-0.json']);
  });

  it('[HLN-04] a live pid with a heartbeat older than ten times the limit loses the lane, and a heartbeat just inside it keeps it (valid, invalid)', async () => {
    await take(1, OTHER_PID);
    expect(await take(1, OWN_PID, NOW + LIMIT_MS)).toBeUndefined();
    const taken = await take(1, OWN_PID, NOW + LIMIT_MS + 1);
    expect(taken?.lane).toBe(0);
    expect(propertyOf(laneRecord(0), 'pid', isNumber)).toBe(OWN_PID);
    expect(readdirSync(lanesFolder)).toStrictEqual(['lane-0.json']);
  });

  it('[HLN-05] a lane file that cannot be read as a holder counts as stale and is taken over (exceptional)', async () => {
    await take(1, OWN_PID);
    for (const junk of [
      '',
      'not json',
      '[]',
      '{"pid":"x","beat":1,"token":"t"}',
      '{"pid":-3,"beat":1,"token":"t"}',
      '{"pid":4343,"beat":1}',
    ]) {
      writeFileSync(laneFile(0), junk);
      const taken = await take(1, OTHER_PID);
      expect(taken?.lane).toBe(0);
      rmSync(laneFile(0));
      await take(1, OWN_PID);
    }
  });

  it('[HLN-06] a release removes the file only when the token in it is the token of the releaser, also when the pid is the same (invalid)', async () => {
    const mine = await take(1, OWN_PID);
    const own = readFileSync(laneFile(0), 'utf8');
    writeFileSync(laneFile(0), own.replace(/"token": "[0-9a-f]+"/u, '"token": "foreign"'));
    if (mine !== undefined) valueOf(await runOp(mine.release()));
    expect(existsSync(laneFile(0))).toBe(true);
    writeFileSync(laneFile(0), own);
    if (mine !== undefined) valueOf(await runOp(mine.release()));
    expect(existsSync(laneFile(0))).toBe(false);
  });

  it('[HLN-07] after a release the lane can be taken again, and a second release does not remove the new holder file (valid, invalid)', async () => {
    const first = await take(1, OWN_PID);
    if (first !== undefined) valueOf(await runOp(first.release()));
    const second = await take(1, OWN_PID);
    expect(second?.lane).toBe(0);
    if (first !== undefined) valueOf(await runOp(first.release()));
    expect(existsSync(laneFile(0))).toBe(true);
  });

  it('[HLN-08] a lane folder that cannot be made gives a state error and a release of a missing file is harmless (exceptional)', async () => {
    writeFileSync(path.join(folder, 'blocker'), 'x');
    const blocked = fileLanes({
      folder: path.join(folder, 'blocker', 'lanes'),
      width: 1,
      pid: OWN_PID,
      isAlive: () => true,
      clock: fakeClock({ now: NOW }),
      staleMs: STALE_MS,
    });
    const result = await runOp(blocked.take(holder()));
    expect(result.kind).toBe('failure');
    const taken = await take();
    rmSync(laneFile(0));
    if (taken !== undefined) expect((await runOp(taken.release())).kind).toBe('ok');
  });

  it('[HLN-09] a liveness check is the only thing that looks at a pid, and it gets the pid of the holder (valid)', async () => {
    await take(1, OTHER_PID);
    const seen: number[] = [];
    const lanes = fileLanes({
      folder: lanesFolder,
      width: 1,
      pid: OWN_PID,
      isAlive: (candidate) => {
        seen.push(candidate);
        return true;
      },
      clock: fakeClock({ now: NOW }),
      staleMs: STALE_MS,
    });
    expect(valueOf(await runOp(lanes.take(holder())))).toBeUndefined();
    expect(seen).toStrictEqual([OTHER_PID]);
  });

  it('[HLN-10] two takers on one stale lane at the same time: exactly one wins and no stale copy stays in the folder (valid)', async () => {
    for (let round = 0; round < 25; round += 1) {
      rmSync(lanesFolder, { recursive: true, force: true });
      await take(1, OTHER_PID);
      alive = [OWN_PID, OTHER_PID, OWN_PID + 1];
      const both = await Promise.all([
        runOp(lanesOf(1, OWN_PID, NOW + LIMIT_MS + 1).take(holder())),
        runOp(lanesOf(1, OWN_PID + 1, NOW + LIMIT_MS + 1).take(holder())),
      ]);
      const winners = both.filter((result) => result.kind === 'ok' && result.value !== undefined);
      expect(winners).toHaveLength(1);
      expect(readdirSync(lanesFolder)).toStrictEqual(['lane-0.json']);
    }
  });

  it('[HLN-11] a lane that a live holder made after the stale read is put back and nothing is taken (exceptional)', async () => {
    await take(1, OTHER_PID);
    const fresh = JSON.stringify({
      ...holder(),
      pid: OTHER_PID + 1,
      token: 'fresh',
      beat: NOW + 1,
    });
    let replaced = false;
    const lanes = fileLanes({
      folder: lanesFolder,
      width: 1,
      pid: OWN_PID,
      isAlive: () => {
        if (!replaced) {
          replaced = true;
          writeFileSync(laneFile(0), fresh);
        }
        return false;
      },
      clock: fakeClock({ now: NOW + 1 }),
      staleMs: STALE_MS,
    });
    expect(valueOf(await runOp(lanes.take(holder())))).toBeUndefined();
    expect(readFileSync(laneFile(0), 'utf8')).toBe(fresh);
    expect(readdirSync(lanesFolder)).toStrictEqual(['lane-0.json']);
  });

  it('[HLN-12] a refresh moves the heartbeat of the own lane to the time of the clock, keeps the token and the holder, and a lane with a foreign token is not touched (valid, invalid)', async () => {
    const clock = fakeClock({ now: NOW });
    const lanes = fileLanes({
      folder: lanesFolder,
      width: 1,
      pid: OWN_PID,
      isAlive: (candidate) => alive.includes(candidate),
      clock,
      staleMs: STALE_MS,
    });
    const taken = valueOf(await runOp(lanes.take(holder())));
    const before = laneRecord(0);
    await clock.advance(MINUTE);
    if (taken !== undefined) valueOf(await runOp(taken.refresh()));
    expect(laneRecord(0)).toStrictEqual({ ...before, beat: NOW + MINUTE });
    expect(await take(1, OTHER_PID, NOW + 2 * MINUTE)).toBeUndefined();
    const foreign = JSON.stringify({ ...before, token: 'foreign', beat: 1 });
    writeFileSync(laneFile(0), foreign);
    if (taken !== undefined) valueOf(await runOp(taken.refresh()));
    expect(readFileSync(laneFile(0), 'utf8')).toBe(foreign);
    rmSync(laneFile(0));
    if (taken !== undefined) valueOf(await runOp(taken.refresh()));
    expect(existsSync(laneFile(0))).toBe(false);
  });
  it('[HLN-13] the lanes of the long group and of the short group use files with different names, so two takers of one width never collide, and an old runner that knows only lane-N files is not touched (valid, exceptional)', async () => {
    const make = (group: 'long' | 'short' | undefined, pid = OWN_PID) =>
      fileLanes({
        folder: lanesFolder,
        width: 1,
        ...(group === undefined ? {} : { group }),
        pid,
        isAlive: (candidate) => alive.includes(candidate),
        clock: fakeClock({ now: NOW }),
        staleMs: STALE_MS,
      });
    const long = valueOf(await runOp(make('long').take(holder())));
    const short = valueOf(await runOp(make('short').take({ ...holder('two'), kind: 'prepare' })));
    expect(long?.lane).toBe(0);
    expect(short?.lane).toBe(0);
    expect(readdirSync(lanesFolder).toSorted()).toStrictEqual(['lane-0.json', 'short-lane-0.json']);
    expect(valueOf(await runOp(make('short', OTHER_PID).take(holder())))).toBeUndefined();
    expect(valueOf(await runOp(make(undefined, OTHER_PID).take(holder())))).toBeUndefined();
    if (short !== undefined) valueOf(await runOp(short.release()));
    expect(readdirSync(lanesFolder)).toStrictEqual(['lane-0.json']);
    expect(laneRecord(0)['slot']).toBe('one');
    if (long !== undefined) valueOf(await runOp(long.release()));
    expect(readdirSync(lanesFolder)).toStrictEqual([]);
  });

  it('[HLN-14] a long job takes a lane under load only when no live lane is held, and a short job takes a lane at any load (valid, invalid)', async () => {
    let busy = true;
    const make = (group: 'long' | 'short') =>
      fileLanes({
        folder: lanesFolder,
        width: 2,
        group,
        pid: OWN_PID,
        isAlive: (candidate) => alive.includes(candidate),
        clock: fakeClock({ now: NOW }),
        staleMs: STALE_MS,
        busy: () => busy,
      });
    const first = valueOf(await runOp(make('long').take(holder())));
    expect(first?.lane).toBe(0);
    expect(valueOf(await runOp(make('long').take(holder('two'))))).toBeUndefined();
    const short = valueOf(await runOp(make('short').take({ ...holder('two'), kind: 'prepare' })));
    expect(short?.lane).toBe(0);
    busy = false;
    expect(valueOf(await runOp(make('long').take(holder('two'))))?.lane).toBe(1);
  });

  it('[HLN-14B] a long job that follows another job of its slot takes a lane while the machine is busy and a live lane is held, and a long job that does not follow waits (valid, invalid)', async () => {
    const other = fileLanes({
      folder: lanesFolder,
      width: 2,
      group: 'long',
      pid: OTHER_PID,
      isAlive: (candidate) => alive.includes(candidate),
      clock: fakeClock({ now: NOW }),
      staleMs: STALE_MS,
    });
    expect(valueOf(await runOp(other.take(holder('two'))))?.lane).toBe(0);
    const lanes = fileLanes({
      folder: lanesFolder,
      width: 2,
      group: 'long',
      pid: OWN_PID,
      isAlive: (candidate) => alive.includes(candidate),
      clock: fakeClock({ now: NOW }),
      staleMs: STALE_MS,
      busy: () => true,
    });
    expect(valueOf(await runOp(lanes.take({ ...holder(), follows: false })))).toBeUndefined();
    const taken = valueOf(await runOp(lanes.take({ ...holder(), follows: true })));
    expect(taken?.lane).toBe(1);
    expect(laneRecord(1)['follows']).toBe(true);
    expect(propertyOf(laneRecord(0), 'pid', isNumber)).toBe(OTHER_PID);
  });

  it('[HLN-15] a lane input with no busy check takes a lane as before (valid)', async () => {
    const taken = await take();
    expect(taken?.lane).toBe(0);
  });

  it('[HLN-16] a lane holds the start time of its holder, and a live holder with the same start and a heartbeat of 15 minutes keeps its lane after a sleep (valid)', async () => {
    starts.set(OTHER_PID, 'Tue Dec 22 10:00:00 2026');
    await take(1, OTHER_PID);
    expect(propertyOf(laneRecord(0), 'start', isString)).toBe('Tue Dec 22 10:00:00 2026');
    expect(await take(1, OWN_PID, NOW + 15 * MINUTE)).toBeUndefined();
    expect(propertyOf(laneRecord(0), 'pid', isNumber)).toBe(OTHER_PID);
  });

  it('[HLN-17] a lane whose pid is alive with another start time is a reused pid and is taken over at once (invalid)', async () => {
    starts.set(OTHER_PID, 'Tue Dec 22 10:00:00 2026');
    await take(1, OTHER_PID);
    starts.set(OTHER_PID, 'Wed Dec 23 08:30:00 2026');
    const taken = await take(1, OWN_PID, NOW + 1);
    expect(taken?.lane).toBe(0);
    expect(propertyOf(laneRecord(0), 'pid', isNumber)).toBe(OWN_PID);
  });

  it('[HLN-18] a lane of the old form with no start, and a lane when the start of its pid cannot be read, keep the pid rule (exceptional)', async () => {
    await take(1, OTHER_PID);
    expect(propertyOf(laneRecord(0), 'start', isString)).toBeUndefined();
    starts.set(OTHER_PID, 'Wed Dec 23 08:30:00 2026');
    expect(await take(1, OWN_PID, NOW + 1)).toBeUndefined();
    rmSync(lanesFolder, { recursive: true, force: true });
    starts.set(OTHER_PID, 'Tue Dec 22 10:00:00 2026');
    await take(1, OTHER_PID);
    starts.delete(OTHER_PID);
    expect(await take(1, OWN_PID, NOW + 1)).toBeUndefined();
  });

  it('[HLN-25] [regression] a lane whose start is a date of the old form keeps its live holder when the reader now gives start ticks, and a lane with other start ticks is taken over (exceptional, invalid)', async () => {
    starts.set(OTHER_PID, 'Tue Dec 22 10:00:00 2026');
    await take(1, OTHER_PID);
    starts.set(OTHER_PID, 'proc:4695948:boot-a');
    expect(await take(1, OWN_PID, NOW + 1)).toBeUndefined();
    expect(propertyOf(laneRecord(0), 'pid', isNumber)).toBe(OTHER_PID);
    rmSync(lanesFolder, { recursive: true, force: true });
    await take(1, OTHER_PID);
    expect(propertyOf(laneRecord(0), 'start', isString)).toBe('proc:4695948:boot-a');
    expect(await take(1, OWN_PID, NOW + 1)).toBeUndefined();
    starts.set(OTHER_PID, 'proc:4699999:boot-a');
    expect((await take(1, OWN_PID, NOW + 2))?.lane).toBe(0);
  });
});
