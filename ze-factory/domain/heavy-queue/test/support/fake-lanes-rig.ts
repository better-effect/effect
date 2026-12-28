import { fakeClock, ok, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HeavyLanes, LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { heavyQueue } from '../../src/queue.ts';
import type { HeavyQueue } from '../../src/queue.ts';
import type { HeavyRequest } from '../../src/queue-state.ts';

export const POLL = 500;
export const NEVER = (): boolean => false;

export function request(slot: string, label = `${slot}-cmd`): HeavyRequest {
  return { kind: 'gate', slot, issue: 7, label, gate: 'preflight' };
}

export function shortGateRequest(slot: string, gate = 'vocabulary'): HeavyRequest {
  return { kind: 'gate', slot, issue: 7, label: `${slot}-${gate}`, gate };
}

export function prepareRequest(slot: string, label = `${slot}-install`): HeavyRequest {
  return { kind: 'prepare', slot, issue: 7, label };
}

export interface FakeLanes extends HeavyLanes {
  readonly held: Set<number>;
  readonly holders: LaneHolder[];
  readonly beats: number[];
}

export function fakeLanes(width: number, taken: readonly number[] = []): FakeLanes {
  const held = new Set<number>(taken);
  const holders: LaneHolder[] = [];
  const beats: number[] = [];
  const takeLane = (holder: LaneHolder): LaneTaken | undefined => {
    for (let lane = 0; lane < width; lane += 1) {
      if (!held.has(lane)) {
        held.add(lane);
        holders.push(holder);
        return {
          lane,
          release: () => async () => {
            held.delete(lane);
            return Promise.resolve(ok(undefined));
          },
          refresh: () => async () => {
            beats.push(lane);
            return Promise.resolve(ok(undefined));
          },
        };
      }
    }
    return undefined;
  };
  return {
    held,
    holders,
    beats,
    take: (holder) => async () => Promise.resolve(ok(takeLane(holder))),
  };
}

export interface FakeLanesRig {
  readonly clock: ReturnType<typeof fakeClock>;
  readonly log: ReturnType<typeof fakeLog>;
  readonly queue: HeavyQueue;
  readonly lanes: FakeLanes;
  readonly shortLanes: FakeLanes;
  readonly sleeping: (ms: number, value: string) => Op<string>;
  readonly events: (slot: string) => readonly string[];
}

export function rigOf(
  width: number,
  lanes: FakeLanes = fakeLanes(width),
  slowWaitMs = 60_000,
  pollMs = POLL,
  beatMs = 100_000,
  shortWidth = 1,
  shortLanes: FakeLanes = fakeLanes(shortWidth),
  longGates?: readonly string[],
): FakeLanesRig {
  const clock = fakeClock();
  const log = fakeLog();
  const queue = heavyQueue(
    { clock, log, lanes, shortLanes, pid: 10, home: '/h' },
    {
      width,
      shortWidth,
      slowWaitMs,
      pollMs,
      beatMs,
      ...(longGates === undefined ? {} : { longGates }),
    },
  );
  const sleeping = (ms: number, value: string): Op<string> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
      return value;
    });
  const events = (slot: string): readonly string[] =>
    log.events.filter((event) => event.slot === slot).map((event) => event.event);
  return { clock, log, queue, lanes, shortLanes, sleeping, events };
}
