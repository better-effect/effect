import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';
import type { HeavyRequest } from '../src/queue-state.ts';
import { LOAD_RENEW_MS, shortWidthBy } from '../src/queue-width.ts';
import type { CoresRule, CoresView } from '../src/queue-width.ts';

const RULE = { cores: 16, loadPerCore: 1.5, minFreeMemoryPercent: 10, floor: 5 };
const OWN = { ...RULE, ownJobLanes: 10 };
const CALM = { running: 0, young: 0, others: 0, load: 0.5, freeMemory: 0.6 };
const JOB_MS = 60_000;
const NEVER = (): boolean => false;
const shortWidthOf = (rule: CoresRule, view: CoresView): number => shortWidthBy(rule, view).lanes;

interface Host {
  readonly load?: () => number;
  readonly freeMemory?: () => number;
  readonly cores?: number;
  readonly fixed?: boolean;
  readonly widthEverySeconds?: number;
}

function rigOf(host: Host) {
  const { fixed, widthEverySeconds, ...facts } = host;
  const every = widthEverySeconds === undefined ? {} : { widthEverySeconds };
  const clock = fakeClock();
  const log = fakeLog();
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes: memoryLanes(3),
      shortLanes: memoryLanes(16),
      pid: 1,
      home: '/h',
      ...facts,
    },
    {
      width: 3,
      shortWidth: 2,
      longGates: ['lint-types'],
      slowWaitMs: 600_000,
      pollMs: 500,
      beatMs: 1e9,
      ...(fixed === true
        ? {}
        : { shortByCores: { loadPerCore: 1.5, minFreeMemoryPercent: 10, ...every } }),
    },
  );
  const work = (ms: number): Op<void> =>
    op('work')(async () => {
      await clock.sleep(ms);
    });
  const started = (): readonly string[] =>
    log.events.filter(({ event }) => event === 'heavy-started').map(({ slot }) => slot ?? '');
  const ask = async (request: HeavyRequest, ms = JOB_MS) =>
    run(queue.run(request, NEVER, work(ms)));
  return { clock, log, ask, started };
}

function requestOf(slot: string, more: Partial<HeavyRequest> = {}): HeavyRequest {
  return { kind: 'request', slot, issue: 7, label: 'rstest', follows: true, ...more };
}

async function drained(
  clock: ReturnType<typeof fakeClock>,
  jobs: readonly Promise<unknown>[],
): Promise<void> {
  for (let at = 0; at < 200; at += 1) await clock.advance(JOB_MS / 10);
  await Promise.all(jobs);
}

describe('the width of the short group: unit tests generated from this BDD description: Given a queue that knows the cores, the load average and the free memory of the machine, When short jobs wait, Then a calm machine gives each core that no long and no prepare job holds a short lane, a load at the bound keeps the fixed width, the load that is left bounds the new jobs and a job younger than the renewal of the load average counts against it, little free memory leaves one lane, a reading that fails and a host without cores keep the fixed width, jobs of one answer run beside each other but never before the first job of another slot, and a request goes before the upkeep and before the background work (HVQ-140 to HVQ-150); Given ownJobLanes too, When the load without the jobs of the runner is under the bound, Then the width does not go below ownJobLanes (HVQ-151), and a load of other programs, a job that the load average does not show yet, the cores that other jobs hold and little free memory still bound it (HVQ-152, HVQ-153); Given widthEverySeconds, When the width or its bound changes, Then the event heavy-width names the lanes and the bound, not more often than that time (HVQ-171, HVQ-172), and a load that cannot be read and a missing key are covered (HVQ-173)', () => {
  it('[HVQ-140] a calm machine gives the cores that no other job holds (valid)', () => {
    expect(shortWidthOf(RULE, CALM)).toBe(16);
    expect(shortWidthOf(RULE, { ...CALM, others: 6 })).toBe(10);
  });

  it('[HVQ-141] a load at or over the bound keeps the fixed width, also when more jobs run already (invalid)', () => {
    for (const load of [1.5, 3]) {
      expect(shortWidthOf(RULE, { ...CALM, load })).toBe(5);
      expect(shortWidthOf(RULE, { ...CALM, load, running: 9 })).toBe(9);
    }
  });

  it('[HVQ-142] below the bound the load that is left is the number of new jobs, less the jobs that the load average does not show yet (valid)', () => {
    const near = { ...CALM, load: 1.25, running: 6 };
    expect(shortWidthOf(RULE, near)).toBe(10);
    expect(shortWidthOf(RULE, { ...near, young: 3 })).toBe(7);
    expect(shortWidthOf(RULE, { ...near, young: 9 })).toBe(6);
  });

  it('[HVQ-143] little free memory leaves one lane, whatever the load (exceptional)', () => {
    expect(shortWidthOf(RULE, { ...CALM, freeMemory: 0.09 })).toBe(1);
    expect(shortWidthOf(RULE, { ...CALM, freeMemory: 0.1 })).toBe(16);
  });

  it('[HVQ-144] a load that is no number and more other jobs than cores keep the fixed width (exceptional)', () => {
    expect(shortWidthOf(RULE, { ...CALM, load: Number.NaN })).toBe(5);
    expect(shortWidthOf(RULE, { ...CALM, others: 40 })).toBe(5);
  });

  it('[HVQ-151] at a load that comes from the own jobs the width stays at ownJobLanes, and with no key it falls to the fixed width as the jobs end (valid, invalid)', () => {
    const busy = { running: 5, young: 0, others: 4, load: 1.7, freeMemory: 0.6 };
    expect(shortWidthOf(RULE, busy)).toBe(5);
    expect(shortWidthOf(OWN, busy)).toBe(10);
    expect(shortWidthOf(OWN, { ...busy, running: 11 })).toBe(11);
    expect(shortWidthOf({ ...OWN, ownJobLanes: 3 }, busy)).toBe(5);
  });

  it('[HVQ-152] a load that other programs make keeps the fixed width, and a job that just started is no own load yet (invalid)', () => {
    const busy = { running: 5, young: 0, others: 4, load: 2.1, freeMemory: 0.6 };
    expect(shortWidthOf(OWN, busy)).toBe(5);
    expect(shortWidthOf(OWN, { ...busy, load: 1.9, young: 5 })).toBe(5);
    expect(shortWidthOf(OWN, { ...busy, load: 1.9 })).toBe(10);
  });

  it('[HVQ-153] the cores of the other jobs, little free memory and a load that is no number bound ownJobLanes (exceptional)', () => {
    const busy = { running: 5, young: 0, others: 9, load: 1.7, freeMemory: 0.6 };
    expect(shortWidthOf(OWN, busy)).toBe(7);
    expect(shortWidthOf(OWN, { ...busy, freeMemory: 0.09 })).toBe(1);
    expect(shortWidthOf(OWN, { ...busy, load: Number.NaN })).toBe(5);
  });

  it('[HVQ-145] twelve slots start within one poll on a calm machine, and with no key the fixed width of two holds (valid, invalid)', async () => {
    for (const [fixed, count] of [
      [false, 12],
      [true, 2],
    ] as const) {
      const { clock, ask, started } = rigOf({ cores: 16, load: () => 0.2, fixed });
      const jobs = Array.from({ length: 12 }, async (_, at) => ask(requestOf(`s${String(at)}`)));
      await clock.advance(0);
      await clock.advance(500);
      expect(started()).toHaveLength(count);
      await drained(clock, jobs);
      expect(started()).toHaveLength(12);
    }
  });

  it('[HVQ-146] jobs that just started hold back the next ones until the load average is renewed (valid)', async () => {
    const { clock, ask, started } = rigOf({ cores: 16, load: () => 1.25 });
    const jobs = Array.from({ length: 12 }, async (_, at) => ask(requestOf(`s${String(at)}`)));
    await clock.advance(0);
    const first = started().length;
    expect(first).toBeLessThanOrEqual(4);
    await clock.advance(LOAD_RENEW_MS);
    await clock.advance(500);
    expect(started().length).toBeGreaterThan(first);
    await drained(clock, jobs);
  });

  it('[HVQ-147] a load that cannot be read and a host that does not know its cores keep the fixed width (exceptional)', async () => {
    for (const host of [
      { cores: 16, load: () => panic(new Error('no load')) },
      { load: () => 0.1 },
      { cores: 16 },
    ]) {
      const { clock, ask, started } = rigOf(host);
      const jobs = Array.from({ length: 5 }, async (_, at) => ask(requestOf(`s${String(at)}`)));
      await clock.advance(0);
      expect(started()).toHaveLength(2);
      await drained(clock, jobs);
    }
  });

  it('[HVQ-148] the jobs of one answer run beside each other, and with no flag a slot runs one job at a time (valid, invalid)', async () => {
    for (const [beside, count] of [
      [true, 4],
      [false, 1],
    ] as const) {
      const { clock, ask, started } = rigOf({ cores: 16, load: () => 0.2 });
      const jobs = Array.from({ length: 4 }, async () => ask(requestOf('one', { beside })));
      await clock.advance(0);
      await clock.advance(500);
      expect(started()).toHaveLength(count);
      await drained(clock, jobs);
    }
  });

  it('[HVQ-149] the first job of another slot goes before the second job of a slot, also when it came later (valid)', async () => {
    const { clock, ask, started } = rigOf({ fixed: true });
    const blocker = ask(requestOf('blocker'), 1000);
    const other = ask(requestOf('blocker-2'), 1000);
    await clock.advance(0);
    const jobs = [
      ask(requestOf('many', { beside: true })),
      ask(requestOf('many', { beside: true })),
      ask(requestOf('late')),
    ];
    await clock.advance(1000);
    await clock.advance(1000);
    expect(started().slice(2)).toStrictEqual(['many', 'late']);
    await drained(clock, [blocker, other, ...jobs]);
  });

  it('[HVQ-150] a request goes before the upkeep and the background work that came earlier, and a stagger of the long group never holds it (valid)', async () => {
    const { clock, log, ask, started } = rigOf({ fixed: true });
    const blockers = [ask(requestOf('a'), 1000), ask(requestOf('b'), 1000)];
    const long = ask({ kind: 'gate', slot: 'long', issue: 7, label: 'lint', gate: 'lint-types' });
    await clock.advance(0);
    const jobs = [
      ask({ kind: 'upkeep', slot: 'upkeep', issue: 7, label: 'format' }),
      ask({ kind: 'prepare', slot: 'pool', issue: 0, label: 'install', background: true }),
      ask(requestOf('r1')),
      ask(requestOf('r2')),
    ];
    await clock.advance(1000);
    await clock.advance(1000);
    expect(started().filter((slot) => slot.startsWith('r'))).toStrictEqual(['r1', 'r2']);
    expect(started()).not.toContain('upkeep');
    expect(log.events.filter(({ event }) => event === 'heavy-held')).toStrictEqual([]);
    await drained(clock, [...blockers, long, ...jobs]);
  });

  it('[HVQ-171] each width names the bound that decided it (valid, exceptional)', () => {
    const busy = { running: 5, young: 0, others: 4, load: 1.7, freeMemory: 0.6 };
    const named = [
      shortWidthBy(OWN, { ...busy, freeMemory: 0.09 }),
      shortWidthBy(OWN, { ...busy, load: Number.NaN }),
      shortWidthBy(OWN, { ...busy, load: 3 }),
      shortWidthBy(OWN, busy),
      shortWidthBy(OWN, { ...busy, others: 9 }),
      shortWidthBy(OWN, { ...busy, running: 6, load: 1.15 }),
      shortWidthBy(OWN, { ...busy, running: 11 }),
    ];
    expect(named).toStrictEqual([
      { lanes: 1, by: 'memory' },
      { lanes: 5, by: 'unread' },
      { lanes: 5, by: 'fixed' },
      { lanes: 10, by: 'own-jobs' },
      { lanes: 7, by: 'cores' },
      { lanes: 11, by: 'load' },
      { lanes: 11, by: 'load' },
    ]);
  });

  it('[HVQ-172] the event names the width at its first read and at a change, and a change inside the time waits for its end (valid)', async () => {
    let load = 0.25;
    const { clock, log, ask } = rigOf({ cores: 16, load: () => load, widthEverySeconds: 10 });
    const widths = () => log.events.filter(({ event }) => event === 'heavy-width');
    const jobs = Array.from({ length: 20 }, async (_, at) => ask(requestOf(`s${String(at)}`)));
    await clock.advance(0);
    expect(widths()).toHaveLength(1);
    expect(widths()[0]?.detail).toStrictEqual({
      lanes: 16,
      by: 'cores',
      running: 0,
      others: 0,
      waiting: 1,
      load: 0.25,
      freeMemoryPercent: 100,
    });
    load = 3;
    await clock.advance(5000);
    expect(widths()).toHaveLength(1);
    await clock.advance(5000);
    expect(widths()).toHaveLength(2);
    expect(widths()[1]?.detail).toMatchObject({ by: 'load', load: 3 });
    await clock.advance(30_000);
    expect(widths()).toHaveLength(2);
    await drained(clock, jobs);
  });

  it('[HVQ-173] a load that cannot be read is named with no load, and with no key no event is written (invalid, exceptional)', async () => {
    const lost = rigOf({
      cores: 16,
      load: () => panic(new Error('no load')),
      widthEverySeconds: 1,
    });
    const first = lost.ask(requestOf('a'), 1000);
    await lost.clock.advance(0);
    expect(lost.log.events.find(({ event }) => event === 'heavy-width')?.detail).toStrictEqual({
      lanes: 2,
      by: 'unread',
      running: 0,
      others: 0,
      waiting: 1,
    });
    await drained(lost.clock, [first]);
    const off = rigOf({ cores: 16, load: () => 0.2 });
    const other = off.ask(requestOf('a'), 1000);
    await drained(off.clock, [other]);
    expect(off.log.events.some(({ event }) => event === 'heavy-width')).toBe(false);
  });
});
