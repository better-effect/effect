import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { fakeClock, run as runOp } from '@better-effect/kernel';
import { isNumber, propertyOf } from '@better-effect/kernel/guards';
import type { Result } from '@better-effect/kernel';
import type { LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fileLanes } from '../src/heavy-lanes.ts';

const OWN_PID = 4242;
const OTHER_PID = 4343;
const DEAD_PID = 999_999;
const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const STALE_MS = 3 * HOUR;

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

describe('file lanes: unit tests generated from this BDD description: Given a lane folder in a temp folder, a width, a pid, a liveness check and a clock, When lanes are taken and released, Then a lane file is made with an exclusive create inside a private folder and holds readable JSON, all lanes held gives nothing, a lane of a dead pid, of an old since or of an unreadable file is taken over, a release removes only the file of its own pid, and nothing sends a signal to a process', () => {
  let folder = '';
  let lanesFolder = '';
  let alive: number[] = [];

  beforeEach(() => {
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
      clock: fakeClock({ now }),
      staleMs: STALE_MS,
    });

  const take = async (width = 1, pid = OWN_PID, now = NOW): Promise<LaneTaken | undefined> =>
    valueOf(await runOp(lanesOf(width, pid, now).take(holder())));

  const laneFile = (lane: number): string => path.join(lanesFolder, `lane-${String(lane)}.json`);
  const laneRecord = (lane: number): unknown => JSON.parse(readFileSync(laneFile(lane), 'utf8'));

  it('[HLN-01] a take makes a private folder and a lane file with readable JSON, and a release removes the file (valid)', async () => {
    const taken = await take();
    expect(taken?.lane).toBe(0);
    expect(statSync(lanesFolder).mode & 0o777).toBe(0o700);
    expect(readFileSync(laneFile(0), 'utf8')).toBe(`${JSON.stringify(holder(), null, 2)}\n`);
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
    expect(laneRecord(1)).toStrictEqual({
      ...holder(),
      pid: OTHER_PID,
    });
  });

  it('[HLN-03] a lane whose pid is not alive is taken over and the new file names the new holder (valid)', async () => {
    const dead = { ...holder(), pid: DEAD_PID };
    await take(1, OWN_PID);
    writeFileSync(laneFile(0), JSON.stringify(dead));
    const taken = await take(1, OTHER_PID);
    expect(taken?.lane).toBe(0);
    expect(laneRecord(0)).toStrictEqual({
      ...holder(),
      pid: OTHER_PID,
    });
  });

  it('[HLN-04] a lane of a live pid whose since is older than the stale limit is taken over, and one just inside the limit is not (valid, invalid)', async () => {
    await take(1, OTHER_PID);
    expect(await take(1, OWN_PID, NOW + STALE_MS)).toBeUndefined();
    const taken = await take(1, OWN_PID, NOW + STALE_MS + 1);
    expect(taken?.lane).toBe(0);
    expect(propertyOf(laneRecord(0), 'pid', isNumber)).toBe(OWN_PID);
  });

  it('[HLN-05] a lane file that cannot be read as a holder counts as stale and is taken over (exceptional)', async () => {
    await take(1, OWN_PID);
    for (const junk of ['', 'not json', '[]', '{"pid":"x","since":1}', '{"pid":-3,"since":1}']) {
      writeFileSync(laneFile(0), junk);
      const taken = await take(1, OTHER_PID);
      expect(taken?.lane).toBe(0);
      rmSync(laneFile(0));
      await take(1, OWN_PID);
    }
  });

  it('[HLN-06] a release removes the file only when the pid in it is the pid of the releaser (invalid)', async () => {
    const mine = await take(1, OWN_PID);
    writeFileSync(laneFile(0), JSON.stringify({ ...holder(), pid: OTHER_PID }));
    if (mine !== undefined) valueOf(await runOp(mine.release()));
    expect(existsSync(laneFile(0))).toBe(true);
    rmSync(laneFile(0));
    if (mine !== undefined) valueOf(await runOp(mine.release()));
    expect(existsSync(laneFile(0))).toBe(false);
  });

  it('[HLN-07] after a release the lane can be taken again, and a second release does not remove the new holder file (valid, invalid)', async () => {
    const first = await take(1, OWN_PID);
    if (first !== undefined) valueOf(await runOp(first.release()));
    const second = await take(1, OTHER_PID);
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
});
