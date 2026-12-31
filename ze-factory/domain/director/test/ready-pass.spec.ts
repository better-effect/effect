import { op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_READY_BUFFER, valueOp } from '@better-effect/zf-model';
import type { ReadyBufferConfig } from '@better-effect/zf-model';
import { GhRateLimitError, PickError } from '@better-effect/tools-pick';
import { candidateRig, redIssue, twoSlots } from '@better-effect/zf-claims/testkit';
import type { CandidateRig } from '@better-effect/zf-claims/testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { fakeGit, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { FillAsk, Filled } from '@better-effect/zf-work-order';
import { noteKit, takeKit } from '../src/ready-adopt.ts';
import {
  READY_BOARD_EVERY_MS,
  READY_DRY_EVERY_MS,
  READY_SKIP_MS,
  maxAgeMsOf,
  readyPass,
} from '../src/ready-pass.ts';
import type { ReadyPorts } from '../src/ready-pass.ts';
import { abortReady, levelOf, newReadyMemory } from '../src/ready-state.ts';
import type { ReadyMemory } from '../src/ready-state.ts';

const MAIN = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const ISSUES = [7, 8, 9];
const ON: ReadyBufferConfig = { ...DEFAULT_READY_BUFFER, size: 2, parallel: 2 };
const FILLED: Filled = { kind: 'filled' };

interface Rig {
  readonly r: CandidateRig;
  readonly asks: FillAsk[];
  readonly peak: () => number;
  readonly ports: ReadyPorts;
}

function rigOf(
  patch: {
    readonly config?: ReadyBufferConfig;
    readonly main?: () => string;
    readonly low?: () => boolean;
    readonly fill?: (ask: FillAsk) => Filled;
    readonly seed?: Parameters<typeof candidateRig>[0];
  } = {},
): Rig {
  const r = candidateRig({
    state: twoSlots(),
    numbers: ISSUES,
    issues: ISSUES.map((issue) => redIssue(issue)),
    ...patch.seed,
  });
  const git = fakeGit({ remote: { 'origin/main': MAIN } });
  const asks: FillAsk[] = [];
  let active = 0;
  let peak = 0;
  const { main } = patch;
  const ports: ReadyPorts = {
    config: patch.config ?? ON,
    candidates: r.ports,
    git: main === undefined ? git : { ...git, revParse: () => valueOp(main()) },
    tracker: r.tracker,
    questionQueue: 730,
    mainClone: '/main',
    budgetLow: patch.low ?? ((): boolean => false),
    breakerMs: 60_000,
    log: r.log,
    now: () => r.clock.now(),
    runDir: '/main/runs/ready',
    fill: (_entry, ask) =>
      op('test-fill')(async () => {
        asks.push(ask);
        active += 1;
        peak = Math.max(peak, active);
        await Promise.resolve();
        active -= 1;
        return patch.fill?.(ask) ?? FILLED;
      }),
  };
  return { r, asks, peak: () => peak, ports };
}

async function pass(rig: Rig, memory: ReadyMemory = newReadyMemory(), after = 0) {
  const report = valueOf(await run(readyPass(rig.ports, memory, rig.r.clock.now() + after)));
  return { report, memory };
}

function events(rig: Rig, name: string): readonly unknown[] {
  return rig.r.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

function writes(rig: Rig): readonly string[] {
  return rig.r.tracker.calls
    .map((call) => call.method)
    .filter((method) => /post|label|createRef|deleteRef|edit|close/iu.test(method));
}

describe('ready pass: unit tests generated from this BDD description: Given a ready buffer config, a team and a board of items, When the pass runs beside the slots, Then it fills the buffer to its size with several items at once and writes nothing to the tracker, it reads no board when the buffer is full, it refreshes the items when main moves or when they are half as old as the limit, it drops an item that a slot runs or that left the list, it holds on a low GitHub budget or a rate limit, also when the budget gets low during the pass, a failed fill is not tried again at once, and a claim takes an item once and tells the saved time', () => {
  it('[RDP-01] the first pass fills the buffer to its size, two at a time, and writes nothing to the tracker (valid)', async () => {
    const rig = rigOf();
    const { report, memory } = await pass(rig);
    expect(report).toStrictEqual({ made: 2, refreshed: 0, dropped: 0, level: 2 });
    expect(rig.peak()).toBe(2);
    expect(rig.asks.map((ask) => ask.issue)).toStrictEqual([7, 8]);
    expect(events(rig, 'ready-made')).toMatchObject([{ level: 1 }, { level: 2 }]);
    expect(writes(rig)).toStrictEqual([]);
    expect(memory.asked).toBe(true);
  });

  it('[RDP-02] a parallel of 1 fills one item after the other (valid)', async () => {
    const rig = rigOf({ config: { ...ON, parallel: 1 } });
    await pass(rig);
    expect(rig.peak()).toBe(1);
  });

  it('[RDP-03] a full buffer reads no board and fills nothing until the board is due (valid)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    await pass(rig, memory, 1000);
    expect(rig.r.reads.count).toBe(1);
    expect(rig.asks).toHaveLength(2);
    await pass(rig, memory, READY_BOARD_EVERY_MS);
    expect(rig.r.reads.count).toBe(2);
  });

  it('[RDP-04] a list with fewer items than the size is asked again only after a minute (exceptional)', async () => {
    const rig = rigOf({ config: { ...ON, size: 5 } });
    const { memory } = await pass(rig);
    expect(levelOf(memory)).toBe(3);
    await pass(rig, memory, READY_DRY_EVERY_MS - 1);
    expect(rig.r.reads.count).toBe(1);
    await pass(rig, memory, READY_DRY_EVERY_MS);
    expect(rig.r.reads.count).toBe(2);
  });

  it('[RDP-05] a new head of main refreshes each item and keeps the level (valid)', async () => {
    const head = { sha: MAIN };
    const rig = rigOf({ main: () => head.sha });
    const { memory } = await pass(rig);
    head.sha = MOVED;
    const { report } = await pass(rig, memory, 1000);
    expect(report).toStrictEqual({ made: 0, refreshed: 2, dropped: 0, level: 2 });
    expect(events(rig, 'ready-stale')).toMatchObject([
      { issue: 7, why: 'main moved' },
      { issue: 8, why: 'main moved' },
    ]);
  });

  it('[RDP-06] an item that is half as old as the limit is refreshed (valid)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    const { report } = await pass(rig, memory, maxAgeMsOf(ON) / 2);
    expect(report.refreshed).toBe(2);
  });

  it('[RDP-07] an item that a slot runs is dropped, and its fill is told to stop (invalid)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    const entry = memory.entries.get(7);
    const slots = [sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) })];
    const state = sampleState({ slots });
    const candidates = {
      ...rig.ports.candidates,
      state: { ...rig.r.ports.state, get: () => state },
    };
    await pass({ ...rig, ports: { ...rig.ports, candidates } }, memory, 1000);
    expect(memory.entries.has(7)).toBe(false);
    expect(entry?.flag.aborted).toBe(true);
    expect(events(rig, 'ready-dropped')).toMatchObject([{ issue: 7, why: 'a slot runs the item' }]);
  });

  it('[RDP-08] an item that left the list is dropped at the next board read and the next line takes its place (invalid)', async () => {
    const numbers = [7, 8, 9];
    const rig = rigOf({ seed: { numbers } });
    const { memory } = await pass(rig);
    numbers.shift();
    await pass(rig, memory, READY_BOARD_EVERY_MS);
    expect(events(rig, 'ready-dropped')).toMatchObject([{ issue: 7, why: 'left the list' }]);
    expect(memory.entries.has(7)).toBe(false);
    await pass(rig, memory, READY_BOARD_EVERY_MS + READY_DRY_EVERY_MS);
    expect([...memory.entries.keys()]).toStrictEqual([8, 9]);
  });

  it('[RDP-09] a low GitHub budget holds the pass before any read and is said once (exceptional)', async () => {
    const rig = rigOf({ low: () => true });
    const { memory } = await pass(rig);
    await pass(rig, memory, 1000);
    expect(rig.r.reads.count).toBe(0);
    expect(events(rig, 'ready-held')).toStrictEqual([{ why: 'github-budget', level: 0 }]);
  });

  it('[RDP-14] a full buffer refreshes nothing while the budget is low, keeps its items, and refreshes them when the budget is back (exceptional)', async () => {
    const head = { sha: MAIN };
    const budget = { low: false };
    const rig = rigOf({ main: () => head.sha, low: () => budget.low });
    const { memory } = await pass(rig);
    head.sha = MOVED;
    budget.low = true;
    const held = await pass(rig, memory, maxAgeMsOf(ON));
    expect(held.report).toStrictEqual({ made: 0, refreshed: 0, dropped: 0, level: 2 });
    expect(rig.asks).toHaveLength(2);
    expect(rig.r.reads.count).toBe(1);
    budget.low = false;
    expect((await pass(rig, memory, maxAgeMsOf(ON))).report.refreshed).toBe(2);
  });

  it('[RDP-15] a budget that gets low during the refresh stops the items that wait and keeps them (exceptional)', async () => {
    const head = { sha: MAIN };
    const budget = { low: false };
    const rig = rigOf({
      config: { ...ON, parallel: 1 },
      main: () => head.sha,
      low: () => budget.low,
      fill: () => {
        budget.low = head.sha === MOVED;
        return FILLED;
      },
    });
    const { memory } = await pass(rig);
    head.sha = MOVED;
    const { report } = await pass(rig, memory, 1000);
    expect(report).toStrictEqual({ made: 0, refreshed: 1, dropped: 0, level: 2 });
    expect(rig.asks).toHaveLength(3);
    expect(events(rig, 'ready-dropped')).toStrictEqual([]);
  });

  it('[RDP-16] a new item whose read fails on a low budget goes with no skip time, and the next item is not read (exceptional)', async () => {
    const budget = { low: false };
    const rig = rigOf({
      config: { ...ON, parallel: 1 },
      low: () => budget.low,
      fill: () => {
        budget.low = true;
        return { kind: 'failed', why: 'issue: budget' };
      },
    });
    const { memory } = await pass(rig);
    expect(rig.asks).toHaveLength(1);
    expect(memory.entries.size).toBe(0);
    expect(memory.skipUntil.size).toBe(0);
    expect(events(rig, 'ready-dropped')).toMatchObject([
      { issue: 7, why: 'the GitHub budget is low' },
      { issue: 8, why: 'the GitHub budget is low' },
    ]);
  });

  it('[RDP-10] a rate limited board read holds the pass for the breaker time, and another failure does not (exceptional)', async () => {
    const limited = rigOf({
      seed: { failure: new GhRateLimitError({ message: 'limit', transient: true }) },
    });
    const { memory } = await pass(limited);
    await pass(limited, memory, 59_000);
    expect(limited.r.reads.count).toBe(1);
    await pass(limited, memory, 61_000);
    expect(limited.r.reads.count).toBe(2);
    const broken = rigOf({ seed: { failure: new PickError({ message: 'no board' }) } });
    const { report } = await pass(broken);
    expect(report.level).toBe(0);
    expect(events(broken, 'ready-board-failed')).toStrictEqual([{ reason: 'failure' }]);
  });

  it('[RDP-11] a failed fill drops the item and does not try it again before the skip time (exceptional)', async () => {
    const rig = rigOf({
      fill: (ask) => (ask.issue === 7 ? { kind: 'failed', why: 'issue: outage' } : FILLED),
    });
    const { memory, report } = await pass(rig);
    expect(report.made).toBe(1);
    expect(events(rig, 'ready-dropped')).toMatchObject([{ issue: 7, why: 'issue: outage' }]);
    await pass(rig, memory, 1000);
    expect([...memory.entries.keys()]).toStrictEqual([8, 9]);
    expect(memory.skipUntil.get(7)).toBe(rig.r.clock.now() + READY_SKIP_MS);
  });

  it('[RDP-12] a claim takes the item once, for its own state only, and an abort empties the buffer (valid, invalid)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    const ports = { log: rig.r.log, now: () => rig.r.clock.now(), maxAgeMs: 1000 };
    expect(takeKit(ports, memory, { issue: 7, state: 'red' })).toBeDefined();
    expect(takeKit(ports, memory, { issue: 7, state: 'red' })).toBeUndefined();
    expect(takeKit(ports, memory, { issue: 8, state: 'green' })).toBeUndefined();
    await pass(rig, memory, 1000);
    expect(memory.entries.size).toBeGreaterThan(0);
    abortReady(memory);
    expect(memory.entries.size).toBe(0);
  });

  it('[RDP-13] an order with kept parts is told as adopted with the saved time, and one with none as missed (valid, invalid)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    const ports = { log: rig.r.log, now: () => rig.r.clock.now(), maxAgeMs: 1000 };
    const taken = takeKit(ports, memory, { issue: 7, state: 'red' });
    const claimed = { slot: 'w1', runId: 'o/m/w1@x', issue: 7, state: 'red' as const };
    noteKit(ports, memory, { claimed, taken, orderMs: 900 });
    expect(events(rig, 'ready-missed')).toStrictEqual([
      { issue: 7, state: 'red', orderMs: 900, level: 1 },
    ]);
    taken?.kit.uses.push(
      { part: 'linked', kept: true, ms: 1400 },
      { part: 'diff', kept: false, ms: 300 },
    );
    noteKit(ports, memory, { claimed, taken, orderMs: 900 });
    expect(events(rig, 'ready-adopted')).toStrictEqual([
      {
        issue: 7,
        state: 'red',
        orderMs: 900,
        level: 1,
        savedMs: 1100,
        ageMs: 0,
        kept: ['linked'],
        refreshed: ['diff'],
      },
    ]);
  });

  it('[RDP-17] with keepForRun an item whose run has no order yet stays for that run, does not fill a place of the buffer, and goes when the order is there or the run is in another state (valid, invalid)', async () => {
    const rig = rigOf({ config: { ...ON, keepForRun: true } });
    const { memory } = await pass(rig);
    const passWith = async (record: ReturnType<typeof sampleRun>): Promise<void> => {
      const state = sampleState({ slots: [sampleSlot({ phase: 'running', run: record })] });
      const candidates = {
        ...rig.ports.candidates,
        state: { ...rig.r.ports.state, get: () => state },
      };
      const ports = { ...rig.ports, candidates };
      await pass({ ...rig, ports }, memory, READY_BOARD_EVERY_MS);
    };
    const open = sampleRun({ issue: 7 });
    await passWith({ ...open, state: 'red' });
    expect([...memory.entries.keys()]).toStrictEqual([7, 8, 9]);
    expect(events(rig, 'ready-dropped')).toStrictEqual([]);
    await passWith({ ...open, state: 'red', orderDigest: 'x' });
    expect(memory.entries.has(7)).toBe(false);
    expect(events(rig, 'ready-dropped')).toMatchObject([{ issue: 7, why: 'a slot runs the item' }]);
  });

  it('[RDP-18] with keepForRun an item of a run in another state is dropped (invalid)', async () => {
    const rig = rigOf({ config: { ...ON, keepForRun: true } });
    const { memory } = await pass(rig);
    const open = sampleRun({ issue: 7 });
    const slots = [sampleSlot({ phase: 'running', run: { ...open, state: 'green' } })];
    const state = sampleState({ slots });
    const candidates = {
      ...rig.ports.candidates,
      state: { ...rig.r.ports.state, get: () => state },
    };
    await pass({ ...rig, ports: { ...rig.ports, candidates } }, memory, 1000);
    expect(memory.entries.has(7)).toBe(false);
  });
});
