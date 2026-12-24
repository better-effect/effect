import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { BODY_FILE } from '../src/gh-tools.ts';
import type { GhRun, GhRunOptions } from '../src/gh-tools.ts';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { trackerPort } from '../src/tracker-port.ts';
import { HELD_COMMENTS, graphEdit, heldItemsOf, heldQuery, heldReader } from '../src/held-items.ts';

const TRUST = { trustedLogins: [] };

interface Sent {
  readonly args: readonly string[];
  readonly options: GhRunOptions;
}

function node(id: number, patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `IC_${String(id)}`,
    fullDatabaseId: String(id),
    url: `https://example.test/c/${String(id)}`,
    author: { login: 'octo', __typename: 'User' },
    authorAssociation: 'OWNER',
    createdAt: '2026-12-18T09:00:00Z',
    updatedAt: '2026-12-18T09:05:00Z',
    body: `note ${String(id)}`,
    ...patch,
  };
}

function issueRow(n: number, nodes: readonly unknown[], total = nodes.length): unknown {
  return {
    number: n,
    fullDatabaseId: String(9000 + n),
    url: `https://example.test/i/${String(n)}`,
    title: `item ${String(n)}`,
    body: 'body',
    state: 'OPEN',
    createdAt: '2026-12-01T00:00:00Z',
    labels: { nodes: [{ name: 'stage:red' }] },
    assignees: { nodes: [{ login: 'octo' }] },
    comments: { totalCount: total, nodes },
  };
}

function answer(rows: Record<string, unknown>): string {
  return JSON.stringify({ data: { repository: rows } });
}

function runOf(reply: (args: readonly string[]) => string | undefined): {
  readonly run: GhRun;
  readonly sent: Sent[];
} {
  const sent: Sent[] = [];
  const run: GhRun = (args, options) => {
    sent.push({ args, options });
    const text = reply(args);
    return async () =>
      Promise.resolve(
        text === undefined
          ? err(new TrackerError({ message: 'down', class: 'outage', status: 502, write: true }))
          : ok(text),
      );
  };
  return { run, sent };
}

async function settled<A>(operation: Op<A, TrackerError>): Promise<A | string> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('the held items read in one GraphQL query: unit tests generated from this BDD description: Given the numbers of the items that slots hold, When the adapter reads them, Then one GraphQL query with one alias per item gives the issue and its last 100 comments in the REST shapes, a bot author keeps its [bot] login, an item with more than 100 comments has no comment list, a missing or odd answer fails as unreadable, and the lease edit of a comment whose node id is known goes through GraphQL with a REST fallback', () => {
  it('[GQH-01] the query names one alias per item with the last 100 comments (valid)', () => {
    const query = heldQuery([12, 13]);
    expect(query).toContain('i12:issue(number:12)');
    expect(query).toContain('i13:issue(number:13)');
    expect(query).toContain(`comments(last:${String(HELD_COMMENTS)})`);
    expect(query.startsWith('query($o:String!,$r:String!)')).toBe(true);
  });

  it('[GQH-02] an answer gives the issue and the comments in the REST shapes and learns the node ids (valid)', () => {
    const learned = new Map<number, string>();
    const bot = node(2, { author: { login: 'helper', __typename: 'Bot' } });
    const items = heldItemsOf(
      answer({ i12: issueRow(12, [node(1), bot]) }),
      [12],
      TRUST,
      (id, at) => learned.set(id, at),
    );
    const item = items?.get(12);
    expect(item?.issue).toMatchObject({
      number: 12,
      restId: 9012,
      state: 'open',
      labels: ['stage:red'],
      assignees: ['octo'],
    });
    expect(item?.comments?.map((each) => [each.id, each.author])).toStrictEqual([
      [1, 'octo'],
      [2, 'helper[bot]'],
    ]);
    expect(item?.comments?.[0]?.updatedAt).toBe('2026-12-18T09:05:00Z');
    expect(learned.get(1)).toBe('IC_1');
  });

  it('[GQH-03] more than 100 comments give no list, and a missing alias leaves its item out (invalid)', () => {
    const items = heldItemsOf(
      answer({ i12: issueRow(12, [node(1)], HELD_COMMENTS + 1), i13: null }),
      [12, 13],
      TRUST,
      () => undefined,
    );
    expect(items?.get(12)?.comments).toBeUndefined();
    expect(items?.has(13)).toBe(false);
    expect(heldItemsOf('not json', [12], TRUST, () => undefined)).toBeUndefined();
    expect(
      heldItemsOf(JSON.stringify({ errors: [] }), [12], TRUST, () => undefined),
    ).toBeUndefined();
  });

  it('[GQH-04] the reader sends one graphql read, skips an empty list and fails on an odd answer (exceptional)', async () => {
    const good = runOf(() => answer({ i12: issueRow(12, [node(1)]) }));
    const reader = heldReader(good.run, 'o/r', TRUST);
    const items = await settled(reader.heldItems([12, 12, -1]));
    expect(typeof items === 'string' ? items : items.size).toBe(1);
    expect(good.sent).toHaveLength(1);
    expect(good.sent[0]?.args.slice(0, 2)).toStrictEqual(['api', 'graphql']);
    expect(good.sent[0]?.args).toContain('o=o');
    expect(good.sent[0]?.options).toStrictEqual({ write: false, partial: true });
    expect(reader.nodeOf(1)).toBe('IC_1');
    const empty = await settled(reader.heldItems([]));
    expect(typeof empty === 'string' ? empty : empty.size).toBe(0);
    expect(good.sent).toHaveLength(1);
    const odd = heldReader(runOf(() => 'odd').run, 'o/r', TRUST);
    expect(await settled(odd.heldItems([12]))).toBe('failure');
  });

  it('[GQH-05] a lease edit of a known comment goes through GraphQL, and a failed mutation or an unknown comment edits through REST (valid)', async () => {
    const restCalls: number[] = [];
    const rest =
      (id: number): Op<void, TrackerError> =>
      async () => {
        restCalls.push(id);
        return Promise.resolve(ok(undefined));
      };
    let mutation: string | undefined = JSON.stringify({
      data: { updateIssueComment: { issueComment: { id: 'IC_1' } } },
    });
    const replies = runOf((args) =>
      args.some((arg) => arg.startsWith('query=mutation'))
        ? mutation
        : answer({ i12: issueRow(12, [node(1)]) }),
    );
    const reader = heldReader(replies.run, 'o/r', TRUST);
    await settled(reader.heldItems([12]));
    const edit = graphEdit(replies.run, reader, rest);
    await settled(edit(1, 'lease'));
    const sent = replies.sent.at(-1);
    expect(sent?.args).toContain(`body=@${BODY_FILE}`);
    expect(sent?.args).toContain('id=IC_1');
    expect(sent?.options).toStrictEqual({ write: true, body: 'lease' });
    expect(restCalls).toStrictEqual([]);
    mutation = undefined;
    await settled(edit(1, 'lease'));
    expect(restCalls).toStrictEqual([1]);
    mutation = JSON.stringify({ data: { updateIssueComment: null } });
    await settled(edit(1, 'lease'));
    await settled(edit(77, 'other'));
    expect(restCalls).toStrictEqual([1, 1, 77]);
  });

  it('[GQH-06] the tracker port gives heldItems with and without a budget, and both views send the held query to gh (valid)', async () => {
    const spawned: ExecInput[] = [];
    const exec: Exec = (input) => {
      spawned.push(input);
      const stdout = answer({ i12: issueRow(12, [node(1)]) });
      return async () => Promise.resolve(ok({ code: 0, stdout, stderr: '' }));
    };
    const base = {
      repository: 'o/r',
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: '/nonexistent-body-folder',
      exec,
      trustedLogins: [],
    };
    const plain = trackerPort(base);
    const paced = trackerPort({ ...base, budget: { cacheEntries: 5, reservePercent: 15 } });
    for (const port of [plain, paced]) {
      const read = port.heldItems;
      expect(read).toBeDefined();
      if (read === undefined) continue;
      const items = await settled(read([12]));
      expect(typeof items === 'string' ? items : items.size).toBe(1);
    }
    expect(spawned.map((input) => input.args.slice(0, 3))).toStrictEqual([
      ['api', 'graphql', '-f'],
      ['api', '-i', 'graphql'],
    ]);
    expect(typeof paced.may?.editComment).toBe('function');
  });
});
