import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../../src/memory-lanes.ts';
import type { QueuePlace } from '../../src/queue-places.ts';
import { heavyQueue } from '../../src/queue.ts';
import type { HeavyRequest } from '../../src/queue-state.ts';
import { ASKED_AFTER_START, LEFT_AT_STOP } from '../fixtures/stop-and-start.ts';

const STEP_MS = 2000;
const DOWN_MS = 14_000;
const WINDOW_MS = 600_000;
const SLOT_PARTS = 2;
const KINDS = { r: 'request', g: 'gate', u: 'upkeep' } as const;

interface Asked {
  readonly atMs: number;
  readonly runMs: number;
  readonly request: HeavyRequest;
}
interface Waits {
  readonly medianS: number;
  readonly p90S: number;
  readonly meanS: number;
}
export interface StopReplay {
  readonly started: number;
  readonly places: number;
  readonly back: Waits;
  readonly others: Waits;
  readonly all: Waits;
}

function kindOf(code: string | undefined): 'request' | 'gate' | 'upkeep' {
  return code === 'r' || code === 'u' ? KINDS[code] : KINDS.g;
}

function isSampled(slot: string): boolean {
  return Number(slot) % SLOT_PARTS === 1;
}

const placesLeft: readonly QueuePlace[] = LEFT_AT_STOP.join(' ')
  .split(' ')
  .map((text) => {
    const [waited, kind, slot = '', label = ''] = text.split(':');
    const since = -DOWN_MS - Number(waited) * 1000;
    return { slot, issue: 1, kind: kindOf(kind), label, since, passed: 0, leftAt: -DOWN_MS };
  })
  .filter(({ slot }) => isSampled(slot));

function isBack(request: HeavyRequest): boolean {
  return placesLeft.some(({ slot, kind }) => slot === request.slot && kind === request.kind);
}

const askedAfter: readonly Asked[] = ASKED_AFTER_START.join(' ')
  .split(' ')
  .map((text) => {
    const [at, code, slot = '', label = '', runS] = text.split(':');
    const kind = kindOf(code);
    const plain = { kind, slot, issue: 1, label, beside: true };
    const request: HeavyRequest = kind === 'request' ? { ...plain, follows: true } : plain;
    return {
      atMs: Number(at) * 1000,
      runMs: Number(runS) * 1000,
      request: kind === 'gate' && isBack(request) ? { ...request, claimedAt: -1 } : request,
    };
  })
  .filter(({ atMs, request }) => isSampled(request.slot) && atMs <= WINDOW_MS);

function waitsOf(waits: readonly number[]): Waits {
  const sorted = waits.toSorted((a, b) => a - b);
  const at = (part: number): number => (sorted[Math.floor(sorted.length * part)] ?? 0) / 1000;
  const sum = sorted.reduce((total, each) => total + each, 0);
  return { medianS: at(0.5), p90S: at(0.9), meanS: sum / Math.max(1, sorted.length) / 1000 };
}

export async function replayStop(keepPlacesMs: number, lanes: number): Promise<StopReplay> {
  const clock = fakeClock({ now: 0 });
  const queue = heavyQueue(
    {
      clock,
      log: fakeLog(),
      lanes: memoryLanes(1),
      shortLanes: memoryLanes(lanes),
      pid: 1,
      home: '/h',
    },
    {
      width: 1,
      shortWidth: lanes,
      slowWaitMs: 1e9,
      pollMs: STEP_MS,
      beatMs: 1e9,
      keepPlacesMs,
      sharedLook: true,
    },
  );
  const places = queue.restore?.(placesLeft) ?? 0;
  const back: number[] = [];
  const others: number[] = [];
  const workOf = (asked: Asked): Op<void> =>
    op('replay-work')(async () => {
      (isBack(asked.request) ? back : others).push(clock.now() - asked.atMs);
      await clock.sleep(asked.runMs);
    });
  const runs: Promise<unknown>[] = [];
  let left = askedAfter.length;
  const askOne = async (asked: Asked): Promise<void> => {
    await run(queue.run(asked.request, () => false, workOf(asked)));
    left -= 1;
  };
  while (left > 0) {
    for (const asked of askedAfter.slice(runs.length)) {
      if (asked.atMs > clock.now()) break;
      runs.push(askOne(asked));
    }
    await clock.advance(STEP_MS);
  }
  await Promise.all(runs);
  const all = [...back, ...others];
  return {
    started: all.length,
    places,
    back: waitsOf(back),
    others: waitsOf(others),
    all: waitsOf(all),
  };
}
