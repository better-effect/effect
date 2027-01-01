import { describe, expect, it } from '@rstest/core';
import { ok, run, panic } from '@better-effect/kernel';
import {
  CHANGE_QUERY,
  CHANGED_ISSUES,
  CHANGED_PULLS,
  githubChanges,
} from '../src/github-changes.ts';
import type { GhRun } from '../src/index.ts';

const AT = '2026-12-18T10:00:00Z';

function portOf(stdout: string) {
  const seen: string[] = [];
  const gh: GhRun = (args) => {
    seen.push(args.join(' '));
    return async () => Promise.resolve(ok(stdout));
  };
  const context = { run: gh, repository: 'octo/repo', trust: { trustedLogins: [] } };
  return { port: githubChanges(context), seen };
}

function graph(issues: unknown, pulls: unknown, more: object = {}): string {
  const repository = { issues: { nodes: issues }, pullRequests: { nodes: pulls } };
  return JSON.stringify({ data: { repository }, ...more });
}

function rowsOf(count: number, updatedAt: string): readonly object[] {
  return Array.from({ length: count }, (_, at) => ({ number: at + 1, updatedAt }));
}

async function itemsOf(stdout: string, since?: string): Promise<unknown> {
  const result = await run(portOf(stdout).port.itemsSince(since));
  return result.kind === 'ok' ? result.value : result.kind;
}

async function wholeOf(issues: readonly object[], pulls: readonly object[], since?: string) {
  const result = await run(portOf(graph(issues, pulls)).port.itemsSince(since));
  return result.kind === 'ok' ? result.value.whole : result.kind;
}

async function eventsOf(lines: readonly object[]): Promise<unknown> {
  const text = lines.map((line) => JSON.stringify(line)).join('\n');
  const result = await run(portOf(text).port.newestEvents());
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('the change feed of GitHub: unit tests generated from this BDD description: Given the newest updated issues and pulls in one GraphQL query and the newest issue events in one REST call, When the feed is read, Then the rows hold the number and the update time (GCF-01), the answer is whole only when each full list reaches back before the asked time (GCF-02), an odd answer fails and never reads as no change (GCF-03), the events give all ids and the changed dependency edges (GCF-04), and an event of a deleted issue is skipped while an odd event fails (GCF-05)', () => {
  it('[GCF-01] one query gives the issues and the pulls with their update time (valid)', async () => {
    const { port, seen } = portOf(
      graph([{ number: 7, updatedAt: AT }], [{ number: 8, updatedAt: AT }]),
    );
    expect(await run(port.itemsSince(undefined))).toMatchObject({
      value: {
        rows: [
          { number: 7, updatedAt: AT },
          { number: 8, updatedAt: AT },
        ],
        whole: true,
      },
    });
    expect(seen).toStrictEqual([`api graphql -f query=${CHANGE_QUERY} -f o=octo -f r=repo`]);
  });

  it('[GCF-02] a full list is whole only when it reaches back before the asked time (valid, exceptional)', async () => {
    const old = { number: 900, updatedAt: '2026-12-18T09:00:00Z' };
    const full = rowsOf(CHANGED_ISSUES, AT);
    const pulls = rowsOf(CHANGED_PULLS, AT);
    expect(await wholeOf(full, [], AT)).toBe(false);
    expect(await wholeOf([...full.slice(1), old], [], AT)).toBe(true);
    expect(await wholeOf([], pulls, AT)).toBe(false);
    expect(await wholeOf([], [...pulls.slice(1), old], AT)).toBe(true);
    expect(await wholeOf(full, [], undefined)).toBe(false);
  });

  it('[GCF-03] an answer with an error, with no list or with an odd row fails (invalid)', async () => {
    const odd = [
      'not json',
      '{}',
      graph([], [], { errors: [{ message: 'late' }] }),
      graph(null, []),
      graph([], undefined),
      graph([null], []),
      graph([{ number: 7 }], []),
      graph([{ number: 7, updatedAt: 'yesterday' }], []),
    ];
    for (const text of odd) expect(await itemsOf(text)).toBe('failure');
  });

  it('[GCF-04] the events give every id and only the edges of dependencies (valid)', async () => {
    const { port, seen } = portOf('');
    await run(port.newestEvents());
    expect(seen).toStrictEqual([
      'api repos/octo/repo/issues/events?per_page=50 --jq .[] | {id, event, number: .issue.number}',
    ]);
    expect(
      await eventsOf([
        { id: 4, event: 'blocked_by_added', number: 7 },
        { id: 3, event: 'labeled', number: 7 },
        { id: 2, event: 'blocking_removed', number: 9 },
      ]),
    ).toStrictEqual({
      ids: [4, 3, 2],
      edges: [
        { id: 4, number: 7 },
        { id: 2, number: 9 },
      ],
    });
  });

  it('[GCF-05] an edge event of a deleted issue is skipped, and an event with no id or no kind fails (invalid, exceptional)', async () => {
    expect(await eventsOf([{ id: 4, event: 'blocked_by_added', number: null }])).toStrictEqual({
      ids: [4],
      edges: [],
    });
    expect(await eventsOf([{ id: 4, event: 'blocked_by_added' }])).toBe('failure');
    expect(await eventsOf([{ event: 'labeled', number: 7 }])).toBe('failure');
    expect(await eventsOf([{ id: 4, number: 7 }])).toBe('failure');
  });
});

describe('thread states', () => {
  it('decodes an issue, a merged PR and an unavailable target in request order', async () => {
    const { port, seen } = portOf(
      JSON.stringify({
        data: {
          repository: {
            n42: { __typename: 'Issue', number: 42, status: 'CLOSED', updatedAt: AT },
            n7: { __typename: 'PullRequest', number: 7, pullStatus: 'MERGED', updatedAt: AT },
            n8: null,
          },
        },
      }),
    );
    const read = port.threadStates;
    if (!read) panic(new Error('thread lookup missing'));
    expect(await run(read([7, 42, 8, 7]))).toMatchObject({
      kind: 'ok',
      value: [
        { number: 7, state: 'MERGED' },
        { number: 42, state: 'CLOSED' },
        { number: 8, state: 'missing' },
      ],
    });
    expect(seen).toHaveLength(1);
  });
  it('does not silently convert a partial response to missing targets', async () => {
    const read = portOf(graph([], [])).port.threadStates;
    if (!read) panic(new Error('thread lookup missing'));
    expect((await run(read([7]))).kind).toBe('failure');
  });
  it('isolates missing and oversized numbers without consuming an unrelated failure', async () => {
    const repository = {
      n7: { __typename: 'Issue', number: 7, status: 'OPEN', updatedAt: AT },
      n8: null,
    };
    const fixture = (type: string) =>
      portOf(
        JSON.stringify({ data: { repository }, errors: [{ type, path: ['repository', 'n8'] }] }),
      );
    const { port, seen } = fixture('NOT_FOUND');
    const read = port.threadStates;
    const unavailable = fixture('INTERNAL').port.threadStates;
    if (!read || !unavailable) panic(new Error('missing lookup'));
    expect(await run(read([2147483648, 7, 8]))).toMatchObject({
      kind: 'ok',
      value: [{ state: 'missing' }, { state: 'OPEN' }, { state: 'missing' }],
    });
    expect(seen.join(' ')).not.toContain('2147483648');
    expect((await run(unavailable([7, 8]))).kind).toBe('failure');
  });
});
