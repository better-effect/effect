import { describe, expect, it } from '@rstest/core';
import { err, ok, run, yieldNow } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { HeldItems, ItemsOptions } from '@better-effect/zf-ports';
import { sampleIssue } from '@better-effect/zf-testkit';
import { BATCH_ITEMS, batchedItems } from '../src/held-batch.ts';
import { heldItemsOf, heldQuery } from '../src/held-items.ts';

interface Asked {
  readonly numbers: readonly number[];
  readonly blockers: readonly number[];
}

function failure(name: TrackerError['class']): TrackerError {
  return new TrackerError({ message: name, class: name, status: undefined, write: false });
}

function rigOf(fail: readonly (TrackerError | undefined)[] = []) {
  const asked: Asked[] = [];
  const faults = [...fail];
  const read = (
    numbers: readonly number[],
    options?: ItemsOptions,
  ): Op<HeldItems, TrackerError> => {
    asked.push({ numbers, blockers: options?.blockers ?? [] });
    const fault = faults.shift();
    const items = new Map(
      numbers.map((n) => [n, { issue: sampleIssue({ number: n }), comments: [] }]),
    );
    return async () => Promise.resolve(fault === undefined ? ok(items) : err(fault));
  };
  const slept: number[] = [];
  const clock: Clock = {
    now: () => 0,
    sleep: async (ms) => {
      slept.push(ms);
      await yieldNow();
    },
  };
  const get = async (made: Op<HeldItems, TrackerError>): Promise<readonly number[] | string> => {
    const got = await made({}, { clock });
    if (got.kind === 'ok') return [...got.value.keys()];
    return got.kind === 'failure' ? got.error.class : got.kind;
  };
  return { asked, read, get, slept };
}

function costOf(query: string, items: number): number {
  const connections = query.match(/\((?:first|last):\d+[^)]*\)/gu)?.length ?? 0;
  const nested = 20 * items;
  return Math.max(1, Math.round((connections + nested) / 100));
}

describe('one query for the item reads of many slots: unit tests generated from this BDD description: Given slots that read items at almost the same time, When the reads come inside one short gap, Then one query starts after the last of them and each reader gets only its items, a gap of 0 sends each read alone, a full batch opens the next one, a rate limit fails every reader with no second call, another failure of a shared query lets each reader ask alone, and a first reader that stops in the gap takes nothing from the others', () => {
  it('[GHQ-01] three readers inside the gap give one query with each number once, and each gets its own items (valid)', async () => {
    const rig = rigOf();
    const read = batchedItems(rig.read, 500);
    const got = await Promise.all([
      rig.get(read([12], { blockers: [12] })),
      rig.get(read([12, 13])),
      rig.get(read([14])),
    ]);
    expect(got).toStrictEqual([[12], [12, 13], [14]]);
    expect(rig.asked).toStrictEqual([{ numbers: [12, 13, 14], blockers: [12] }]);
    expect(rig.slept).toStrictEqual([500]);
  });

  it('[GHQ-02] a read that comes after the query started opens a new one, so no reader gets an answer from before its question (valid)', async () => {
    const rig = rigOf();
    const read = batchedItems(rig.read, 500);
    await rig.get(read([12]));
    await rig.get(read([12]));
    expect(rig.asked).toHaveLength(2);
  });

  it('[GHQ-03] a gap of 0 sends each read alone, and an empty read waits for nothing (invalid)', async () => {
    const rig = rigOf();
    const off = batchedItems(rig.read, 0);
    await Promise.all([rig.get(off([12])), rig.get(off([13]))]);
    expect(rig.asked).toHaveLength(2);
    expect(await rig.get(batchedItems(rig.read, 500)([]))).toStrictEqual([]);
    expect(rig.slept).toStrictEqual([]);
  });

  it('[GHQ-04] a full batch opens the next one (invalid)', async () => {
    const rig = rigOf();
    const read = batchedItems(rig.read, 500);
    await Promise.all(
      Array.from({ length: BATCH_ITEMS + 1 }, async (_, at) => rig.get(read([at + 1]))),
    );
    expect(rig.asked.map((each) => each.numbers.length)).toStrictEqual([BATCH_ITEMS, 1]);
  });

  it('[GHQ-05] a rate limit fails each reader and asks nothing again, another failure is asked again alone (exceptional)', async () => {
    const limited = rigOf([failure('rate-limited')]);
    const held = batchedItems(limited.read, 500);
    const both = await Promise.all([limited.get(held([12])), limited.get(held([13]))]);
    expect(both).toStrictEqual(['rate-limited', 'rate-limited']);
    expect(limited.asked).toHaveLength(1);
    const down = rigOf([failure('outage')]);
    const read = batchedItems(down.read, 500);
    const got = await Promise.all([down.get(read([12])), down.get(read([13]))]);
    expect(got).toStrictEqual([[12], [13]]);
    expect(down.asked).toHaveLength(3);
    const single = rigOf([failure('outage')]);
    expect(await single.get(batchedItems(single.read, 500)([12]))).toBe('outage');
    expect(single.asked).toHaveLength(1);
  });

  it('[GHQ-09] a first reader that stops in the gap ends alone, the second gets its item from the one query, and the next reader opens a new one (exceptional)', async () => {
    const rig = rigOf();
    const read = batchedItems(rig.read, 20);
    const stop = new AbortController();
    const first = run(read([12]), {}, { signal: stop.signal });
    const second = run(read([13]));
    stop.abort(new Error('stopped'));
    expect((await first).kind).not.toBe('ok');
    const got = await second;
    expect(got.kind === 'ok' ? [...got.value.keys()] : got.kind).toStrictEqual([13]);
    expect(rig.asked).toHaveLength(1);
    expect(await rig.get(read([14]))).toStrictEqual([14]);
    expect(rig.asked).toHaveLength(2);
  });
});

describe('a pull request read as an item: unit tests generated from this BDD description: Given a number that is a pull request, When the item query reads it, Then its title, labels and comments come in the same answer as those of the issues, a merged or closed one reads as closed, an unknown state shape does not drop it, and a query for 20 items with blockers costs few points', () => {
  const row = (state: Record<string, unknown>): string =>
    JSON.stringify({
      data: {
        repository: {
          i25: {
            number: 25,
            fullDatabaseId: '9025',
            url: 'https://example.test/pull/25',
            title: 'a pull',
            body: '',
            createdAt: '2026-12-01T00:00:00Z',
            labels: { totalCount: 0, nodes: [] },
            assignees: { totalCount: 0, nodes: [] },
            comments: { totalCount: 0, nodes: [] },
            ...state,
          },
        },
      },
    });
  const stateOf = (state: Record<string, unknown>): string | undefined =>
    heldItemsOf(row(state), [25], { trustedLogins: [] }, () => undefined)?.get(25)?.issue.state;

  it('[GHQ-06] an open pull is open, and a merged or closed one is closed (valid)', () => {
    expect(
      ['OPEN', 'MERGED', 'CLOSED'].map((state) => stateOf({ pullState: state })),
    ).toStrictEqual(['open', 'closed', 'closed']);
    expect(stateOf({ state: 'CLOSED' })).toBe('closed');
  });

  it('[GHQ-07] a row with no state reads as open, like the REST decoder (invalid)', () => {
    expect(stateOf({})).toBe('open');
  });

  it('[GHQ-08] a query for 20 items with their blockers costs at most 7 points by the cost rule of GitHub (exceptional)', () => {
    const numbers = Array.from({ length: 20 }, (_, at) => at + 1);
    const query = heldQuery(numbers, numbers);
    expect(costOf(query, 20)).toBeLessThanOrEqual(7);
    expect(query).toContain('blockedBy(first:20)');
  });
});
