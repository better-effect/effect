import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { fakeClock, run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fileLanes, HOLDER_START_TTL_MS } from '../src/heavy-lanes.ts';

const OWN_PID = 4242;
const OTHER_PID = 4343;
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const STALE_MS = 2 * MINUTE;
const WIDTH = 3;
const START = 'Tue Dec 22 10:00:00 2026';

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function holder(pid: number): LaneHolder {
  return {
    pid,
    home: '/home/a',
    kind: 'gate',
    slot: 'one',
    issue: 7,
    label: 'pnpm preflight',
    since: NOW,
  };
}

describe('lanes under load and the cost of a take: unit tests generated from this BDD description: Given a long lane group and a machine under load, When a long job asks for a lane, Then the first lane of an idle group opens at once and a group with a live holder stays closed until the load drops, a dead or stale holder does not close it, and a take reads the start time of its own pid once and of a foreign holder once per minute, so a poll every 500 ms does not freeze the event loop with ps calls', () => {
  let folder = '';
  let alive: number[] = [];
  let reads: number[] = [];
  let busy = true;
  const clock = fakeClock({ now: NOW });

  beforeEach(async () => {
    await clock.setTime(NOW);
    folder = mkdtempSync(path.join(tmpdir(), 'ad-lanes-load-'));
    alive = [OWN_PID, OTHER_PID];
    reads = [];
    busy = true;
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const lanesOf = (pid: number, withBusy = true) =>
    fileLanes({
      folder: path.join(folder, 'heavy-lanes'),
      width: WIDTH,
      pid,
      isAlive: (candidate) => alive.includes(candidate),
      startOf: (candidate) => {
        reads.push(candidate);
        return START;
      },
      clock,
      staleMs: STALE_MS,
      ...(withBusy ? { busy: () => busy } : {}),
    });

  const take = async (
    lanes: ReturnType<typeof lanesOf>,
    pid: number,
  ): Promise<LaneTaken | undefined> => valueOf(await runOp(lanes.take(holder(pid))));

  it('[HLN-19] under load the first long job takes a lane, the next one waits while that lane is live, and it takes a lane when the load drops (valid, invalid)', async () => {
    const first = await take(lanesOf(OWN_PID), OWN_PID);
    expect(first?.lane).toBe(0);
    expect(await take(lanesOf(OTHER_PID), OTHER_PID)).toBeUndefined();
    busy = false;
    expect((await take(lanesOf(OTHER_PID), OTHER_PID))?.lane).toBe(1);
  });

  it('[HLN-20] a lane of a dead holder does not close the group under load, and a lane of a stale heartbeat does not either (exceptional)', async () => {
    await take(lanesOf(OTHER_PID), OTHER_PID);
    alive = [OWN_PID];
    expect((await take(lanesOf(OWN_PID), OWN_PID))?.lane).toBe(0);
    alive = [OWN_PID, OTHER_PID];
    const later = NOW + 11 * STALE_MS;
    await clock.setTime(later);
    expect((await take(lanesOf(OTHER_PID), OTHER_PID))?.lane).toBe(0);
  });

  it('[HLN-21] with no busy check, or with no load, the lanes fill up to the width as before (valid)', async () => {
    busy = false;
    const lanes = lanesOf(OWN_PID);
    const taken = [await take(lanes, OWN_PID), await take(lanes, OWN_PID)];
    expect(taken.map((lane) => lane?.lane)).toStrictEqual([0, 1]);
    const plain = lanesOf(OTHER_PID, false);
    expect((await take(plain, OTHER_PID))?.lane).toBe(2);
    expect(await take(plain, OTHER_PID)).toBeUndefined();
  });

  it('[HLN-22] one lanes object reads the start time of its own pid once over many takes, also when it checks lanes that it holds itself (valid)', async () => {
    busy = false;
    const lanes = lanesOf(OWN_PID);
    for (let round = 0; round < WIDTH + 2; round += 1) await take(lanes, OWN_PID);
    expect(reads.filter((pid) => pid === OWN_PID)).toStrictEqual([OWN_PID]);
  });

  it('[HLN-23] the start time of a foreign holder is read once per minute, and again after it, so a poll does not call ps on every try (valid, exceptional)', async () => {
    await take(lanesOf(OTHER_PID), OTHER_PID);
    reads = [];
    busy = false;
    const lanes = lanesOf(OWN_PID);
    for (let round = 0; round < 5; round += 1) await take(lanes, OWN_PID);
    expect(reads.filter((pid) => pid === OTHER_PID)).toHaveLength(1);
    await clock.advance(HOLDER_START_TTL_MS + 1);
    await take(lanes, OWN_PID);
    expect(reads.filter((pid) => pid === OTHER_PID)).toHaveLength(2);
  });

  it('[HLN-24] a start time that cannot be read is not kept: the lane file has no start and the next take asks again (invalid)', async () => {
    busy = false;
    let answers = 0;
    const lanes = fileLanes({
      folder: path.join(folder, 'heavy-lanes'),
      width: 1,
      pid: OWN_PID,
      isAlive: () => true,
      startOf: () => {
        answers += 1;
        return undefined;
      },
      clock,
      staleMs: STALE_MS,
    });
    const first = valueOf(await runOp(lanes.take(holder(OWN_PID))));
    expect(first?.lane).toBe(0);
    if (first !== undefined) valueOf(await runOp(first.release()));
    valueOf(await runOp(lanes.take(holder(OWN_PID))));
    expect(answers).toBe(2);
  });
});
