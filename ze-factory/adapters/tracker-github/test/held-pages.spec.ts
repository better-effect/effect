import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { HeldItem } from '@better-effect/zf-ports';
import type { GhRun, GhRunOptions } from '../src/gh-tools.ts';
import { heldReader } from '../src/held-items.ts';
import { HELD_PAGES, olderQuery } from '../src/held-pages.ts';

const TRUST = { trustedLogins: [] };

function rowsOf(from: number, to: number): readonly Record<string, unknown>[] {
  return Array.from({ length: to - from + 1 }, (_, at) => ({
    id: `IC_${String(from + at)}`,
    fullDatabaseId: String(from + at),
    url: `https://example.test/c/${String(from + at)}`,
    author: { login: 'octo', __typename: 'User' },
    authorAssociation: 'OWNER',
    createdAt: '2026-12-18T09:00:00Z',
    updatedAt: '2026-12-18T09:05:00Z',
    body: `note ${String(from + at)}`,
  }));
}

interface Page {
  readonly total: number;
  readonly from: number;
  readonly to: number;
  readonly cursor?: string;
}

function connection(page: Page): Record<string, unknown> {
  return {
    totalCount: page.total,
    pageInfo: {
      hasPreviousPage: page.from > 1,
      startCursor: page.cursor ?? `c${String(page.from)}`,
    },
    nodes: rowsOf(page.from, page.to),
  };
}

function issueRow(n: number, page: Page): Record<string, unknown> {
  return {
    number: n,
    fullDatabaseId: String(9000 + n),
    url: `https://example.test/i/${String(n)}`,
    title: `item ${String(n)}`,
    body: 'body',
    state: 'OPEN',
    createdAt: '2026-12-01T00:00:00Z',
    labels: { totalCount: 1, nodes: [{ name: 'stage:red' }] },
    assignees: { totalCount: 1, nodes: [{ login: 'octo' }] },
    comments: connection(page),
  };
}

function answer(rows: Record<string, unknown>, errors?: unknown): string {
  return JSON.stringify({
    data: { repository: rows },
    ...(errors === undefined ? {} : { errors }),
  });
}

interface Rig {
  readonly run: GhRun;
  readonly queries: string[];
  readonly options: GhRunOptions[];
}

function rigOf(replies: readonly (string | undefined)[]): Rig {
  const queries: string[] = [];
  const options: GhRunOptions[] = [];
  const left = [...replies];
  const run: GhRun = (args, given) => {
    queries.push(args.find((arg) => arg.startsWith('query=')) ?? '');
    options.push(given);
    const text = left.shift();
    return async () =>
      Promise.resolve(
        text === undefined
          ? err(new TrackerError({ message: 'down', class: 'outage', status: 502, write: false }))
          : ok(text),
      );
  };
  return { run, queries, options };
}

async function itemOf(
  rig: Rig,
  n = 12,
  numbers: readonly number[] = [n],
): Promise<HeldItem | undefined> {
  const read: Op<ReadonlyMap<number, HeldItem>, TrackerError> = heldReader(
    rig.run,
    'o/r',
    TRUST,
  ).heldItems(numbers);
  const result = await read({});
  return result.kind === 'ok' ? result.value.get(n) : undefined;
}

describe('the older comments of a long item through GraphQL: unit tests generated from this BDD description: Given an item with more than 100 comments, When the held items are read, Then the older pages come from follow-up queries that carry all long items at once, the list has every comment in its order, and an item keeps no comment list, so that REST reads it, when a page fails, its count moved, its cursor is odd or it has too many pages', () => {
  it('[HPG-01] three pages of 250 comments give one list from the oldest to the newest (valid)', async () => {
    const rig = rigOf([
      answer({ i12: issueRow(12, { total: 250, from: 151, to: 250 }) }),
      answer({ i12: { comments: connection({ total: 250, from: 51, to: 150 }) } }),
      answer({ i12: { comments: connection({ total: 250, from: 1, to: 50 }) } }),
    ]);
    const comments = (await itemOf(rig))?.comments ?? [];
    expect(comments.map((comment) => comment.id)).toStrictEqual(
      Array.from({ length: 250 }, (_, at) => at + 1),
    );
    expect(rig.queries[1]).toContain('before:"c151"');
    expect(rig.queries[2]).toContain('before:"c51"');
    expect(rig.options[1]).toStrictEqual({ write: false, partial: true, priority: 'first' });
  });

  it('[HPG-02] two long items share each follow-up query, and a short item is in none (valid)', async () => {
    const rig = rigOf([
      answer({
        i12: issueRow(12, { total: 101, from: 2, to: 101 }),
        i13: issueRow(13, { total: 102, from: 3, to: 102 }),
        i14: issueRow(14, { total: 2, from: 1, to: 2 }),
      }),
      answer({
        i12: { comments: connection({ total: 101, from: 1, to: 1 }) },
        i13: { comments: connection({ total: 102, from: 1, to: 2 }) },
      }),
    ]);
    expect((await itemOf(rig, 13, [12, 13, 14]))?.comments).toHaveLength(102);
    expect(rig.queries).toHaveLength(2);
    expect(rig.queries[1]).toContain('i12:issue');
    expect(rig.queries[1]).toContain('i13:issue');
    expect(rig.queries[1]).not.toContain('i14:issue');
  });

  it('[HPG-03] a count that moved between two pages gives no list (invalid)', async () => {
    const rig = rigOf([
      answer({ i12: issueRow(12, { total: 101, from: 2, to: 101 }) }),
      answer({ i12: { comments: connection({ total: 102, from: 1, to: 1 }) } }),
    ]);
    const item = await itemOf(rig);
    expect(item?.issue.number).toBe(12);
    expect(item?.comments).toBeUndefined();
  });

  it('[HPG-04] an odd cursor or more pages than the limit sends no follow-up query (invalid)', async () => {
    const odd = rigOf([
      answer({ i12: issueRow(12, { total: 101, from: 2, to: 101, cursor: 'x"){evil}' }) }),
    ]);
    expect((await itemOf(odd))?.comments).toBeUndefined();
    const total = HELD_PAGES * 100 + 1;
    const long = rigOf([answer({ i12: issueRow(12, { total, from: total - 99, to: total }) })]);
    expect((await itemOf(long))?.comments).toBeUndefined();
    expect([odd.queries.length, long.queries.length]).toStrictEqual([1, 1]);
  });

  it('[HPG-05] a failed page or an error on the item keeps the item without its list (exceptional)', async () => {
    const first = answer({ i12: issueRow(12, { total: 101, from: 2, to: 101 }) });
    const page = { i12: { comments: connection({ total: 101, from: 1, to: 1 }) } };
    const failed = await itemOf(rigOf([first, undefined]));
    expect([failed?.issue.number, failed?.comments]).toStrictEqual([12, undefined]);
    const errors = [{ message: 'x', path: ['repository', 'i12', 'comments'] }];
    expect((await itemOf(rigOf([first, answer(page, errors)])))?.comments).toBeUndefined();
  });

  it('[HPG-06] the query quotes the cursor and names one alias per item (valid)', () => {
    const query = olderQuery([{ number: 7, before: 'Y3Vyc29y' }]);
    expect(query).toContain('i7:issueOrPullRequest(number:7){...on Issue{comments(last:100,');
    expect(query.split('before:"Y3Vyc29y"')).toHaveLength(3);
    expect(query).toContain('pageInfo{hasPreviousPage startCursor}');
  });
});
