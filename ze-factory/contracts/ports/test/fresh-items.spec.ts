import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import { flushTracker, freshComments, freshItem, prefetchItems } from '../src/index.ts';
import type { HeldItem, HeldItems, ItemsOptions } from '../src/index.ts';

const ISSUE: IssueSnapshot = {
  number: 7,
  restId: 70,
  title: 't',
  url: 'u',
  state: 'open',
  labels: [],
  body: '',
  createdAt: '2026-12-01T00:00:00Z',
  assignees: [],
};

function comment(id: number, body: string): TrackerComment {
  return {
    id,
    url: `u${String(id)}`,
    author: 'octo',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    body,
    trusted: true,
  };
}

const GRAPH = [comment(1, 'graph')];
const REST = [comment(2, 'rest')];
const DOWN = new TrackerError({ message: 'down', class: 'outage', status: 502, write: false });

function value<A>(answer: A): Op<A, TrackerError> {
  return async () => Promise.resolve(ok(answer));
}

interface Fake {
  readonly calls: string[];
  readonly asked: (ItemsOptions | undefined)[];
  readonly issue: (n: number) => Op<IssueSnapshot, TrackerError>;
  readonly comments: (n: number) => Op<readonly TrackerComment[], TrackerError>;
  readonly heldItems?: (
    numbers: readonly number[],
    options?: ItemsOptions,
  ) => Op<HeldItems, TrackerError>;
}

function fake(graph: HeldItem | 'fail' | 'none' | undefined): Fake {
  const calls: string[] = [];
  const asked: (ItemsOptions | undefined)[] = [];
  const base = {
    calls,
    asked,
    issue: () => {
      calls.push('rest-issue');
      return value(ISSUE);
    },
    comments: () => {
      calls.push('rest-comments');
      return value<readonly TrackerComment[]>(REST);
    },
  };
  if (graph === 'none') return base;
  return {
    ...base,
    heldItems: (numbers, options) => {
      calls.push('graph');
      asked.push(options);
      if (graph === 'fail') return async () => Promise.resolve(err(DOWN));
      const items = new Map<number, HeldItem>();
      if (graph !== undefined) items.set(numbers[0] ?? 0, graph);
      return value<HeldItems>(items);
    },
  };
}

async function settled<A>(operation: Op<A, TrackerError>): Promise<A | string> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('the fresh read of an item through GraphQL: unit tests generated from this BDD description: Given a tracker port that may read items through one GraphQL query, When a safety read asks for the comments or the issue of an item, Then it takes the GraphQL answer when it holds every comment, and it reads REST when the query fails, leaves the item out or has more than one page of comments; a prefetch and a flush only run when the port has them', () => {
  it('[FRI-01] the comments come from one GraphQL query with the blockers of the item, and REST is not read (valid)', async () => {
    const port = fake({ issue: ISSUE, comments: GRAPH });
    expect(await settled(freshComments(port, 7))).toStrictEqual(GRAPH);
    expect(port.calls).toStrictEqual(['graph']);
    expect(port.asked).toStrictEqual([{ blockers: [7] }]);
  });

  it('[FRI-02] a failed query, a missing item (a partial answer) or a port with no query reads the comments through REST (invalid)', async () => {
    for (const graph of ['fail', undefined, 'none'] as const) {
      const port = fake(graph);
      expect(await settled(freshComments(port, 7))).toStrictEqual(REST);
      expect(port.calls.at(-1)).toBe('rest-comments');
    }
  });

  it('[FRI-03] an item with more comments than the page reads its comments through REST, so no older marker is lost (exceptional)', async () => {
    const port = fake({ issue: ISSUE, comments: undefined });
    expect(await settled(freshComments(port, 7))).toStrictEqual(REST);
    const item = await settled(freshItem(port, 7));
    expect(item).toStrictEqual({ issue: ISSUE, comments: REST });
    expect(port.calls).toStrictEqual(['graph', 'rest-comments', 'graph', 'rest-comments']);
  });

  it('[FRI-04] the issue and the comments come from one query, and a failed query reads both through REST (valid)', async () => {
    const graph = fake({ issue: ISSUE, comments: GRAPH });
    expect(await settled(freshItem(graph, 7))).toStrictEqual({ issue: ISSUE, comments: GRAPH });
    expect(graph.calls).toStrictEqual(['graph']);
    const down = fake('fail');
    expect(await settled(freshItem(down, 7))).toStrictEqual({ issue: ISSUE, comments: REST });
    expect(down.calls.toSorted()).toStrictEqual(['graph', 'rest-comments', 'rest-issue']);
  });

  it('[FRI-05] a failed REST read after a failed query fails the fresh read (exceptional)', async () => {
    const port = {
      comments: () => async () => Promise.resolve(err(DOWN)),
      heldItems: () => async () => Promise.resolve(err(DOWN)),
    };
    expect(await settled(freshComments(port, 7))).toBe('failure');
  });

  it('[FRI-06] a prefetch runs only on a port that has one and never fails the caller, and a flush runs only when the port has one (valid)', async () => {
    const asked: (readonly number[])[] = [];
    const options: (ItemsOptions | undefined)[] = [];
    let flushed = 0;
    const port = {
      prefetch: (numbers: readonly number[], given?: ItemsOptions) => {
        asked.push(numbers);
        options.push(given);
        return async () => Promise.resolve(err(DOWN));
      },
      flush: () => {
        flushed += 1;
      },
    };
    expect((await prefetchItems(port, [3, 4], [3])({})).kind).toBe('ok');
    expect((await prefetchItems(port, [])({})).kind).toBe('ok');
    expect((await prefetchItems({}, [3])({})).kind).toBe('ok');
    expect(asked).toStrictEqual([[3, 4]]);
    expect((await prefetchItems(port, [5], [], true)({})).kind).toBe('ok');
    expect(options).toStrictEqual([{ blockers: [3] }, { blockers: [], watched: true }]);
    flushTracker(port);
    flushTracker({});
    expect(flushed).toBe(1);
  });
});
