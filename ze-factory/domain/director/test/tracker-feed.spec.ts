import { describe, expect, it } from '@rstest/core';
import { err, ok, panic } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { heldAtOf, heldOf, prefetchItems, sharedOf, watchedOf } from '@better-effect/zf-ports';
import type { HeldItem, HeldItems, ItemEvents, TrackerPort } from '@better-effect/zf-ports';
import { SAMPLE_REPOSITORY, fakeTracker, sampleIssue } from '@better-effect/zf-testkit';
import { shareTracker } from '../src/tracker-share.ts';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const SHARE_MS = 15_000;
const HELD_MS = 60_000;
const TICK_MS = 15_000;
const OLD = '2026-12-18T09:00:00Z';
const DOWN = new TrackerError({ message: 'down', class: 'outage', status: 502, write: false });

function comment(id: number, body: string): TrackerComment {
  return { id, url: '', author: 'octo', createdAt: OLD, updatedAt: OLD, body, trusted: true };
}

interface World {
  readonly changes: Map<number, string>;
  events: ItemEvents;
  down: boolean;
  polls: number;
  readonly queries: (readonly number[])[];
}

function rigOf(enabled = true) {
  const time = { at: START };
  const clock: Clock = { now: () => time.at, sleep: async () => Promise.resolve() };
  const world: World = {
    changes: new Map(),
    events: { ids: [1], edges: [] },
    down: false,
    polls: 0,
    queries: [],
  };
  const fake = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [12, 13, 3].map((number) => sampleIssue({ number })),
      comments: { 12: [comment(501, 'one')], 13: [comment(601, 'two')] },
    },
    clock,
  );
  const itemOf = (n: number): HeldItem => ({
    issue: sampleIssue({ number: n }),
    comments: [comment(500 + n, `graph ${String(n)}`)],
    blockers: [{ number: 3, open: true, labels: [] }],
  });
  const port: TrackerPort = {
    ...fake,
    heldItems:
      (numbers): Op<HeldItems, TrackerError> =>
      async () => {
        world.queries.push(numbers);
        return Promise.resolve(ok(new Map(numbers.map((n) => [n, itemOf(n)]))));
      },
    changes: {
      itemsSince: () => async () => {
        world.polls += 1;
        if (world.down) return Promise.resolve(err(DOWN));
        const rows = [...world.changes].map(([number, updatedAt]) => ({ number, updatedAt }));
        return Promise.resolve(ok({ rows, whole: true }));
      },
      newestEvents: () => async () => Promise.resolve(world.down ? err(DOWN) : ok(world.events)),
    },
  };
  const share = shareTracker(port, {
    now: () => time.at,
    shareMs: SHARE_MS,
    heldEveryMs: HELD_MS,
    feed: { enabled, everySeconds: 15, maxAgeSeconds: 600 },
  });
  const count = (method: string): number =>
    fake.calls.filter((call) => call.method === method).length;
  const tick = async (held: readonly number[] = []): Promise<void> => {
    time.at += TICK_MS;
    share.newTick();
    await share.refreshHeld(held)({});
    time.at += 1;
  };
  const change = (n: number): void => {
    world.changes.set(n, new Date(time.at).toISOString());
  };
  return { fake, share, time, world, count, tick, change };
}

async function value<A>(operation: Op<A, TrackerError>): Promise<A> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

describe('the reads behind the change feed: unit tests generated from this BDD description: Given the share of the tracker port with the change feed on, When slots read items through the watched and the held views, Then an unchanged item is read once for many ticks (TFD-01), a change of another machine is read after the next poll (TFD-02), an own write is read at once (TFD-03), a new blocker, a closed blocker and a changed blocker are read although the item did not change (TFD-04), the plain view, the shared view and a pull always follow the old rules (TFD-05), a feed that fails or is off gives the old polls back (TFD-06), the held query asks only the changed items (TFD-07), the proof time of a held item is the poll before the last (TFD-08), and a prefetch skips unchanged items only for a watched reader (TFD-09)', () => {
  it('[TFD-01] an unchanged issue, its comments and its labels are read once for many ticks (valid)', async () => {
    const { share, count, tick } = rigOf();
    await tick();
    for (let at = 0; at < 4; at += 1) {
      const view = watchedOf(share.port);
      await value(view.issue(12));
      await value(view.comments(12));
      expect(await value(view.comments(12, OLD))).toHaveLength(1);
      await value(view.dependencies(12));
      await tick();
    }
    expect([count('issue'), count('comments'), count('dependencies')]).toStrictEqual([1, 1, 1]);
  });

  it('[TFD-02] a change that another machine made between two ticks is read after the next poll, and the other item stays (valid)', async () => {
    const rig = rigOf();
    await rig.tick();
    const view = watchedOf(rig.share.port);
    await value(view.issue(12));
    await value(view.issue(13));
    rig.change(12);
    await rig.tick();
    await value(view.issue(12));
    await value(view.issue(13));
    expect(rig.count('issue')).toBe(3);
  });

  it('[TFD-03] an own write makes its item old at once, with no poll (valid)', async () => {
    const rig = rigOf();
    await rig.tick();
    const view = watchedOf(rig.share.port);
    await value(view.comments(12));
    await rig.tick();
    await value(rig.share.port.postComment(12, 'mine'));
    expect((await value(view.comments(12))).map((each) => each.body)).toContain('mine');
    expect(rig.count('comments')).toBe(2);
  });

  it('[TFD-04] the blockers are read again after a new edge, after a change of a blocker, and after an own write to a blocker (exceptional)', async () => {
    const rig = rigOf();
    await rig.tick();
    const view = watchedOf(rig.share.port);
    const again = async (): Promise<number> => {
      await prefetchItems(rig.share.port, [12], [12], true)({});
      await value(view.dependencies(12));
      return rig.world.queries.length;
    };
    expect(await again()).toBe(1);
    await rig.tick();
    expect(await again()).toBe(1);
    rig.world.events = { ids: [2, 1], edges: [{ id: 2, number: 12 }] };
    for (let at = 0; at < 4; at += 1) await rig.tick();
    expect(await again()).toBe(2);
    rig.change(3);
    await rig.tick();
    expect(await again()).toBe(3);
    await rig.tick();
    await value(rig.share.port.addLabel(3, 'stage:green'));
    expect(await again()).toBe(4);
  });

  it('[TFD-05] the plain view calls each time, the shared view starts each tick empty, and a pull is never held back by the feed (invalid)', async () => {
    const rig = rigOf();
    await rig.tick();
    await value(rig.share.port.issue(12));
    await rig.tick();
    await value(rig.share.port.issue(12));
    await rig.tick();
    await value(sharedOf(rig.share.port).issue(12));
    expect(rig.count('issue')).toBe(3);
    await watchedOf(rig.share.port).pull(40)({});
    await rig.tick();
    await watchedOf(rig.share.port).pull(40)({});
    expect(rig.count('pull')).toBe(2);
  });

  it('[TFD-06] a feed that fails for three intervals and a feed that is off read again on each tick (invalid, exceptional)', async () => {
    const rig = rigOf();
    await rig.tick();
    const view = watchedOf(rig.share.port);
    await value(view.issue(12));
    rig.world.down = true;
    for (let at = 0; at < 4; at += 1) await rig.tick();
    await value(view.issue(12));
    await rig.tick();
    await value(view.issue(12));
    expect(rig.count('issue')).toBe(3);
    const off = rigOf(false);
    expect(watchedOf(off.share.port)).toBe(sharedOf(off.share.port));
    await off.tick();
    await value(watchedOf(off.share.port).issue(12));
    await off.tick();
    await value(watchedOf(off.share.port).issue(12));
    expect([off.count('issue'), off.world.polls]).toStrictEqual([2, 0]);
    expect(off.share.feedReport()).toBeUndefined();
  });

  it('[TFD-07] the held query asks only the items that changed, and no query goes out when none did (valid)', async () => {
    const rig = rigOf();
    await rig.tick();
    await rig.tick([12, 13]);
    for (let at = 0; at < 5; at += 1) await rig.tick([12, 13]);
    expect(rig.world.queries).toStrictEqual([[12, 13]]);
    rig.change(13);
    await rig.tick([12, 13]);
    expect(rig.world.queries).toStrictEqual([[12, 13], [13]]);
    await value(heldOf(rig.share.port).comments(12));
    expect(rig.count('comments')).toBe(0);
  });

  it('[TFD-08] the held time of an unchanged item is the poll before the last one, and an item that changed has none (valid, exceptional)', async () => {
    const rig = rigOf();
    await rig.tick();
    await rig.tick([12]);
    for (let at = 0; at < 6; at += 1) await rig.tick([12]);
    const now = rig.time.at;
    expect(heldAtOf(rig.share.port, 12)).toBe(now - 1 - TICK_MS - 1);
    rig.change(12);
    await rig.tick();
    expect(heldAtOf(rig.share.port, 12)).toBeUndefined();
  });

  it('[TFD-09] a prefetch of a normal reader reads the item again, and the report counts the served reads (valid)', async () => {
    const rig = rigOf();
    await rig.tick();
    await prefetchItems(rig.share.port, [12], [12])({});
    await rig.tick();
    await prefetchItems(rig.share.port, [12], [12], true)({});
    expect(rig.world.queries).toHaveLength(1);
    await value(watchedOf(rig.share.port).issue(12));
    await prefetchItems(rig.share.port, [12], [12])({});
    expect(rig.world.queries).toHaveLength(2);
    expect(rig.share.feedReport()).toBeUndefined();
    rig.time.at += HELD_MS;
    expect(rig.share.feedReport()).toMatchObject({ polls: 2, served: 1 });
  });
});
