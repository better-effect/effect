import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { FakeClock, Op } from '@better-effect/kernel';
import { claimForFreeSlots } from '@better-effect/zf-claims';
import type { CandidatePorts, ClaimTick } from '@better-effect/zf-claims';
import { COUNTED_TEXT, candidateRig, redIssue, sourceOf } from '@better-effect/zf-claims/testkit';
import type { CandidateRig } from '@better-effect/zf-claims/testkit';
import { TrackerError } from '@better-effect/zf-model';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { writeLane } from '@better-effect/zf-tracker-github';
import type { WriteLane } from '@better-effect/zf-tracker-github';

const ISSUES = 400;
const CASE_MS = 180_000;
const ROUND_MS = 300_000;
const READ_MS = 400;
const WRITE_MS = 600;
const STEP_MS = 250;
const LIMITS = COUNTED_TEXT.replace('`claim-parallel`: 1', '`claim-parallel`: 500');
const OLD = Object.freeze({ stopOnLimit: true, freshReads: 0 });
const QUEUED = Object.freeze({ ...OLD, writeWidth: 3, laneWaitMs: 60_000 });
const SHARED = Object.freeze({ ...QUEUED, shareNewWork: true });

type Tuning = Partial<CandidatePorts>;

interface Runner {
  readonly name: string;
  readonly lane: WriteLane;
  readonly rig: CandidateRig;
  readonly ports: CandidatePorts;
}

interface World {
  readonly clock: FakeClock;
  readonly numbers: readonly number[];
  readonly base: CandidateRig;
}

function worldOf(count = ISSUES): World {
  const numbers = Array.from({ length: count }, (_, at) => at + 100);
  const base = candidateRig({
    numbers,
    issues: numbers.map((n) => redIssue(n, ['stage:plan', 'priority:P2'])),
  });
  return { clock: base.clock, numbers, base };
}

function limited(waitMs: number): TrackerError {
  return new TrackerError({
    message: 'write lane',
    class: 'rate-limited',
    status: undefined,
    write: true,
    retryAfterMs: waitMs,
    refused: 'lane',
  });
}

function laned<A>(
  clock: FakeClock,
  lane: WriteLane,
  call: { readonly creates: boolean; readonly createsAfter?: number },
  send: () => Op<A, TrackerError>,
): Op<A, TrackerError> {
  return op<{ errors: TrackerError }>('test-laned')(async (ctx) => {
    const turn = await ctx.use(lane.enter({ ...call, stops: () => undefined }));
    if (turn.kind === 'refused') return ctx.fail(limited(turn.waitMs));
    await clock.sleep(WRITE_MS);
    return ctx.use(send());
  });
}

function trackerOf({ base, clock }: World, lane: WriteLane): CandidatePorts['tracker'] {
  const { tracker } = base;
  const read = <A>(send: () => Op<A, TrackerError>): Op<A, TrackerError> =>
    op<{ errors: TrackerError }>('test-read')(async (ctx) => {
      await clock.sleep(READ_MS);
      return ctx.use(send());
    });
  return {
    ...tracker,
    issue: (n) => read(() => tracker.issue(n)),
    comments: (n, since) => read(() => tracker.comments(n, since)),
    createRef: (ref, sha, createsAfter = 0) =>
      laned(clock, lane, { creates: false, createsAfter }, () => tracker.createRef(ref, sha)),
    postComment: (n, body) =>
      laned(clock, lane, { creates: true }, () => tracker.postComment(n, body)),
    assign: (n) => laned(clock, lane, { creates: false }, () => tracker.assign(n)),
  };
}

function runnerOf(world: World, name: string, slots: number, tuning: Tuning): Runner {
  const own = Array.from({ length: slots }, (_, at) => `${name}-worker-${String(at + 1)}`);
  const state = sampleState({
    slots: own.map((slot) => sampleSlot({ slot, agentId: `octo/${name}/${slot}` })),
  });
  const rig = candidateRig({ numbers: world.numbers, state, limitsText: LIMITS });
  const lane = writeLane({ gapMs: 1000, createsPerHour: 400 });
  const ports = {
    ...rig.ports,
    clock: world.clock,
    tracker: trackerOf(world, lane),
    source: sourceOf(world.base, () => world.numbers, { count: 0 }, undefined),
    ...tuning,
  };
  return { name, lane, rig, ports };
}

async function driven<A>(clock: FakeClock, work: Promise<A>): Promise<A> {
  const state = { done: false };
  const watchWork = async (): Promise<A> => {
    try {
      return await work;
    } finally {
      state.done = true;
    }
  };
  const ended = watchWork();
  while (!state.done) await clock.advance(STEP_MS);
  return ended;
}

async function roundOf({ clock }: World, runners: readonly Runner[]): Promise<readonly number[][]> {
  const start = clock.now();
  const keepGoing = (): boolean => clock.now() < start + ROUND_MS;
  const rounds = runners.map(async ({ ports }): Promise<ClaimTick> => {
    const work = claimForFreeSlots(ports, { now: start, exclude: [], keepGoing });
    const result = await run(work, {}, { clock });
    return result.kind === 'ok' ? result.value : panic(new Error(`round: ${result.kind}`));
  });
  const ticks = await driven(clock, Promise.all(rounds));
  return ticks.map((tick) => tick.claimed.map((each) => each.issue));
}

function skips({ rig }: Runner, why: string): number {
  return rig.log.events.filter((event) => event.detail?.['why'] === why).length;
}

const EXISTS = 'claim ref exists';
const FAILED = 'claim ref failed';

describe('two runners on one list: unit tests generated from this BDD description: Given 400 new plans, a write lane of one write a second that refuses a wait over 10 seconds, and runners with more free slots than the lane takes at once, When a claim round runs, Then with the old config most slots are refused and the round ends (CTR-01), with claimWalk.writeWidth and claimWalk.laneWaitSeconds the round goes on and fills the slots with no refusal (CTR-02), two runners that know each other fill their slots with no collision and hold no issue twice (CTR-03), without the share they collide and still hold no issue twice (CTR-04), a runner whose share is empty takes the rest of the list (CTR-05), a long hold of the lane ends the round after one refusal (CTR-06), and a full hour of creates leaves no ref behind (CTR-07)', () => {
  it(
    '[CTR-01] with the old config the lane refuses most of the slots and the round ends early (invalid)',
    async () => {
      const world = worldOf();
      const mac = runnerOf(world, 'mac', 100, OLD);
      const [claimed = []] = await roundOf(world, [mac]);
      expect(claimed.length).toBeLessThan(20);
      expect(skips(mac, FAILED)).toBeGreaterThan(50);
    },
    CASE_MS,
  );

  it(
    '[CTR-02] with a queue for the writes every slot claims in one round (valid)',
    async () => {
      const world = worldOf();
      const mac = runnerOf(world, 'mac', 90, QUEUED);
      const [claimed = []] = await roundOf(world, [mac]);
      expect(claimed).toHaveLength(90);
      expect(skips(mac, FAILED)).toBe(0);
    },
    CASE_MS,
  );

  it(
    '[CTR-03] two runners that share the list fill their slots with no collision (valid)',
    async () => {
      const world = worldOf();
      const mac = runnerOf(world, 'mac', 80, SHARED);
      const win = runnerOf(world, 'win', 80, SHARED);
      mac.ports.memory.peers.set('octo/win', world.clock.now());
      win.ports.memory.peers.set('octo/mac', world.clock.now());
      const [ofMac = [], ofWin = []] = await roundOf(world, [mac, win]);
      expect([ofMac.length, ofWin.length]).toStrictEqual([80, 80]);
      expect(new Set([...ofMac, ...ofWin]).size).toBe(160);
      expect(skips(mac, EXISTS) + skips(win, EXISTS)).toBe(0);
    },
    CASE_MS,
  );

  it(
    '[CTR-04] without the share they collide, and no issue has two holders (invalid)',
    async () => {
      const world = worldOf();
      const mac = runnerOf(world, 'mac', 40, QUEUED);
      const win = runnerOf(world, 'win', 40, QUEUED);
      const [ofMac = [], ofWin = []] = await roundOf(world, [mac, win]);
      expect(new Set([...ofMac, ...ofWin]).size).toBe(ofMac.length + ofWin.length);
      expect(skips(mac, EXISTS) + skips(win, EXISTS)).toBeGreaterThan(20);
    },
    CASE_MS,
  );

  it(
    '[CTR-05] a runner with an idle peer takes the whole list, its own share first (exceptional)',
    async () => {
      const world = worldOf(30);
      const mac = runnerOf(world, 'mac', 30, SHARED);
      mac.ports.memory.peers.set('octo/win', world.clock.now());
      const [claimed = []] = await roundOf(world, [mac]);
      expect(claimed.toSorted((a, b) => a - b)).toStrictEqual([...world.numbers]);
    },
    CASE_MS,
  );

  it(
    '[CTR-06] a hold of ten minutes ends the round, and no waiting slot is refused in its turn (exceptional)',
    async () => {
      const world = worldOf();
      const mac = runnerOf(world, 'mac', 60, QUEUED);
      mac.lane.hold(world.clock.now(), 600_000);
      const [claimed = []] = await roundOf(world, [mac]);
      expect(claimed).toStrictEqual([]);
      expect(skips(mac, FAILED)).toBeLessThanOrEqual(3);
      expect(world.base.tracker.refs()).toStrictEqual([]);
    },
    CASE_MS,
  );

  it(
    '[CTR-07] when the hour has room for few creates, each ref that stands has its claim (exceptional)',
    async () => {
      const world = worldOf();
      const mac = runnerOf(world, 'mac', 60, QUEUED);
      const lane = writeLane({ gapMs: 1000, createsPerHour: 20 });
      const ports = { ...mac.ports, tracker: trackerOf(world, lane) };
      const [claimed = []] = await roundOf(world, [{ ...mac, ports }]);
      expect(claimed.length).toBeGreaterThanOrEqual(17);
      expect(claimed.length).toBeLessThanOrEqual(20);
      expect(world.base.tracker.refs()).toHaveLength(claimed.length);
    },
    CASE_MS,
  );
});
