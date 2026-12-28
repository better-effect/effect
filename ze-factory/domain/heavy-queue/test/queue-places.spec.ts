import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { placeBook, placesOf } from '../src/queue-places.ts';
import type { QueuePlace } from '../src/queue-places.ts';
import { heavyQueue } from '../src/queue.ts';
import { emptyQueue, enqueue, mayStart, placed, start } from '../src/queue-state.ts';
import type { HeavyRequest } from '../src/queue-state.ts';

const KEEP_MS = 60_000;
const POLL_MS = 500;
const JOB_MS = 5000;

function placeFor(slot: string, more: Partial<QueuePlace> = {}): QueuePlace {
  const plain = { slot, issue: 7, kind: 'request', label: 'spec' } as const;
  return { ...plain, since: -9000, passed: 0, leftAt: -1000, ...more };
}

function asked(slot: string, more: Partial<HeavyRequest> = {}): HeavyRequest {
  return { kind: 'request', slot, issue: 7, label: 'spec', follows: true, ...more };
}

function rigOf(keepPlacesMs?: number) {
  const clock = fakeClock({ now: 0 });
  const log = fakeLog();
  const queue = heavyQueue(
    { clock, log, lanes: memoryLanes(1), shortLanes: memoryLanes(1), pid: 1, home: '/h' },
    {
      width: 1,
      slowWaitMs: 1e9,
      pollMs: POLL_MS,
      beatMs: 1e9,
      ...(keepPlacesMs === undefined ? {} : { keepPlacesMs }),
    },
  );
  const work = op('work')(async () => {
    await clock.sleep(JOB_MS);
  });
  const ask = async (request: HeavyRequest): Promise<unknown> =>
    run(queue.run(request, () => false, work));
  const pass = async (ms: number): Promise<void> => {
    for (let gone = 0; gone < ms; gone += POLL_MS) await clock.advance(POLL_MS);
  };
  const started = (): readonly (string | undefined)[] =>
    log.events.filter(({ event }) => event === 'heavy-started').map(({ slot }) => slot);
  return { queue, log, ask, pass, started };
}

const ALL = (): boolean => true;

describe('kept places of the queue: unit tests generated from this BDD description: Given the places that a stop left, When the next queue gets them, Then a job of the same slot, issue and kind takes its old place before the new jobs (HVQ-200) and its label uses the place up while another label only borrows it (HVQ-201), another run, a background job and a place that is too old get none, also when the clock went back (HVQ-202), a queue with no key keeps none (HVQ-203); When the queue is asked for its places, Then it names the running jobs that the stop ends, the waiting jobs in their order and the places that nobody took, and no background job (HVQ-204), and a running job that is marked as one that ends with the runner is named whatever its kind is (HVQ-207); and a place that is given to a job keeps the count of the jobs that passed it (HVQ-205)', () => {
  it('[HVQ-200] the jobs of the old queue start in their old order, before a job that came first after the start (valid)', async () => {
    const { queue, log, ask, pass, started } = rigOf(KEEP_MS);
    expect(queue.restore?.([placeFor('old-1'), placeFor('old-2')])).toBe(2);
    const jobs = [ask(asked('busy'))];
    await pass(POLL_MS);
    jobs.push(ask(asked('new')), ask(asked('old-2')), ask(asked('old-1')));
    await pass(5 * JOB_MS);
    await Promise.all(jobs);
    expect(started()).toStrictEqual(['busy', 'old-1', 'old-2', 'new']);
    const queued = log.events.filter(({ event }) => event === 'heavy-queued');
    expect(queued.map(({ slot, detail }) => [slot, detail?.['waitedMs']])).toStrictEqual([
      ['busy', undefined],
      ['new', undefined],
      ['old-2', 8000],
      ['old-1', 8000],
    ]);
  });

  it('[HVQ-201] another label borrows the oldest place of its run, and the own label uses it up (valid)', () => {
    const book = placeBook(KEEP_MS);
    book.restore([placeFor('a', { label: 'build' }), placeFor('a')], 0);
    expect(book.take(asked('a', { label: 'install' }), 0)?.rank).toBe(-2);
    expect(book.take(asked('a', { label: 'install' }), 0)?.rank).toBe(-2);
    expect(book.take(asked('a'), 0)?.rank).toBe(-1);
    expect(book.take(asked('a'), 0)?.rank).toBe(-2);
    expect(book.take(asked('a', { label: 'build' }), 0)?.rank).toBe(-2);
    expect(book.take(asked('a'), 0)).toBeUndefined();
  });

  it('[HVQ-202] another slot, issue or kind, a background job and an old place get no place (invalid)', () => {
    const book = placeBook(KEEP_MS);
    book.restore([placeFor('a')], 0);
    const others = [asked('b'), asked('a', { issue: 8 }), asked('a', { kind: 'gate' })];
    for (const other of [...others, asked('a', { background: true })]) {
      expect(book.take(other, 0)).toBeUndefined();
    }
    expect(book.left(KEEP_MS - 1001)).toHaveLength(1);
    expect(book.take(asked('a'), KEEP_MS - 1000)).toBeUndefined();
    expect(book.restore([placeFor('a', { leftAt: -KEEP_MS })], 0)).toBe(0);
    expect(book.restore([placeFor('a', { leftAt: 5 * KEEP_MS })], 0)).toBe(1);
    expect(book.left(KEEP_MS)).toStrictEqual([]);
    expect(placeBook(0).restore([placeFor('a', { leftAt: 1 })], 0)).toBe(0);
  });

  it('[HVQ-203] a queue with no key restores nothing and keeps the order of the arrivals (exceptional)', async () => {
    const { queue, ask, pass, started } = rigOf();
    expect(queue.restore?.([placeFor('old')])).toBe(0);
    const jobs = [ask(asked('busy'))];
    await pass(POLL_MS);
    jobs.push(ask(asked('new')), ask(asked('old')));
    await pass(4 * JOB_MS);
    await Promise.all(jobs);
    expect(started()).toStrictEqual(['busy', 'new', 'old']);
  });

  it('[HVQ-204] the places are the lost running jobs, then the waiting jobs and the places that nobody took, in their order (valid)', async () => {
    const { queue, ask, pass } = rigOf(KEEP_MS);
    queue.restore?.([placeFor('gone'), placeFor('back')]);
    const jobs = [ask(asked('busy'))];
    await pass(POLL_MS);
    jobs.push(ask(asked('new')), ask(asked('pool', { background: true })), ask(asked('back')));
    await pass(POLL_MS);
    const slotsOf = (isLost: (kind: string) => boolean) =>
      queue.places?.(isLost).map(({ slot, since, leftAt }) => [slot, since, leftAt]);
    const now = 2 * POLL_MS;
    const waiting = [
      ['gone', -9000, -1000],
      ['back', -9000, now],
      ['new', POLL_MS, now],
    ];
    expect(slotsOf(ALL)).toStrictEqual([['busy', 0, now], ...waiting]);
    expect(slotsOf((kind) => kind !== 'request')).toStrictEqual(waiting);
    await pass(5 * JOB_MS);
    await Promise.all(jobs);
    expect(placesOf(emptyQueue(), 0, ALL)).toStrictEqual([]);
  });

  it('[HVQ-207] a running job with the mark endsWithRunner is lost whatever its kind is, and one with no mark follows its kind (valid, invalid)', () => {
    const none = (): boolean => false;
    const runningOf = (more: Partial<HeavyRequest>) => {
      const added = enqueue(emptyQueue(), asked('a', { kind: 'prepare', ...more }), 0);
      return start(added.state, added.job.id);
    };
    const marked = runningOf({ endsWithRunner: true });
    expect(placesOf(marked, 5, none)).toMatchObject([{ slot: 'a', kind: 'prepare', leftAt: 5 }]);
    expect(placesOf(runningOf({}), 5, none)).toStrictEqual([]);
    expect(placesOf(runningOf({}), 5, ALL)).toHaveLength(1);
    const pooled = runningOf({ endsWithRunner: true, background: true });
    expect(placesOf(pooled, 5, ALL)).toStrictEqual([]);
  });

  it('[HVQ-205] a job that was passed 8 times before the stop goes first after it, and a passed count grows only for the jobs that were before (valid, invalid)', () => {
    const first = enqueue(emptyQueue(), asked('new'), 0);
    const added = enqueue(first.state, { ...asked('old'), follows: false }, 0);
    expect(mayStart(added.state, added.job.id, 1)).toBe(false);
    const overdue = placed(added, -1, { since: -5, passed: 8 });
    expect(overdue.state.waiting.map(({ slot }) => slot)).toStrictEqual(['old', 'new']);
    expect(overdue.job).toMatchObject({ since: -5, passed: 8, rank: -1 });
    expect(mayStart(overdue.state, added.job.id, 1)).toBe(true);
    const early = placed(added, -1, { since: 9, passed: 0 });
    expect(early.job.since).toBe(0);
    expect(start(early.state, first.job.id).waiting[0]?.passed).toBe(1);
    expect(start(early.state, added.job.id).waiting[0]?.passed).toBe(0);
  });
});
