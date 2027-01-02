import { heldItemsOf } from '../src/held-decode.ts';
import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { Exec, HeldItem, HeldItems } from '@better-effect/zf-ports';
import { fullIDOf } from '../src/graph-ids.ts';
import { heldQuery, heldReader } from '../src/held-items.ts';
import { runnerOf } from '../src/tracker-run.ts';

const TRUST = { trustedLogins: [] };
const BIG = '8019155815';

function comment(id: string): Record<string, unknown> {
  return {
    id: `IC_${id}`,
    fullDatabaseId: id,
    url: `https://example.test/c/${id}`,
    author: { login: 'octo', __typename: 'User' },
    authorAssociation: 'OWNER',
    createdAt: '2026-12-18T09:00:00Z',
    updatedAt: '2026-12-18T09:00:00Z',
    body: 'claim',
  };
}

function issue(n: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    number: n,
    fullDatabaseId: '7231630546',
    url: `https://example.test/i/${String(n)}`,
    title: 't',
    body: 'b',
    state: 'OPEN',
    createdAt: '2026-12-01T00:00:00Z',
    labels: { totalCount: 0, nodes: [] },
    assignees: { totalCount: 0, nodes: [] },
    comments: { totalCount: 1, nodes: [comment(BIG)] },
    ...extra,
  };
}

function partialAnswer(rows: Record<string, unknown>): string {
  return JSON.stringify({
    data: { repository: rows },
    errors: [{ type: 'NOT_FOUND', path: ['repository', 'i99'], message: 'Could not resolve' }],
  });
}

async function settled<A>(operation: Op<A, TrackerError>): Promise<A | string> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : result.kind;
}

function execOf(code: number, stdout: string): Exec {
  return () => async () => Promise.resolve(ok({ code, stdout, stderr: 'gh: Could not resolve' }));
}

describe('GraphQL reads with full ids, blockers and partial answers: unit tests generated from this BDD description: Given GraphQL answers of GitHub as the probes of cli/cli showed them (ids as BigInt text, a NOT_FOUND alias next to a found one with exit code 1), When the adapter decodes them, Then ids above 32 bits keep their exact value, an id that a number cannot hold exactly is refused, the blockers of an asked item come with it, and a partial answer gives the items that it has instead of failing them all', () => {
  it('[GQR-01] a full database id in decimal text gives the exact number (valid)', () => {
    expect(fullIDOf(BIG)).toBe(8_019_155_815);
    expect(fullIDOf('1')).toBe(1);
  });

  it('[GQR-02] a number, a leading zero, a sign, empty text or an id above 2^53 is refused (invalid)', () => {
    expect(fullIDOf(8_019_155_815)).toBeUndefined();
    expect(fullIDOf('0123')).toBeUndefined();
    expect(fullIDOf('-5')).toBeUndefined();
    expect(fullIDOf('')).toBeUndefined();
    expect(fullIDOf('9007199254740993')).toBeUndefined();
    expect(fullIDOf(null)).toBeUndefined();
  });

  it('[GQR-03] the query asks fullDatabaseId and asks the blockers only of the asked items (valid)', () => {
    const query = heldQuery([12, 13], [12]);
    expect(query).toContain('fullDatabaseId');
    expect(query).not.toMatch(/\bdatabaseId\b/u);
    expect(query.match(/blockedBy\(first:20\)/gu)?.length).toBe(1);
    expect(query.indexOf('blockedBy')).toBeLessThan(query.indexOf('i13:'));
  });

  it('[GQR-04] a comment id above 32 bits and the blockers decode, and an item with more than 100 blockers has no blocker list (valid)', () => {
    const items = heldItemsOf(
      partialAnswer({
        i12: issue(12, {
          blockedBy: {
            totalCount: 1,
            nodes: [
              {
                number: 5,
                state: 'OPEN',
                labels: { totalCount: 1, nodes: [{ name: 'stage:red' }] },
              },
            ],
          },
        }),
        i13: issue(13, { blockedBy: { totalCount: 101, nodes: [] } }),
        i99: null,
      }),
      [12, 13, 99],
      TRUST,
      () => undefined,
    );
    const found: HeldItems = items ?? new Map<number, HeldItem>();
    const twelve = found.get(12);
    expect(twelve?.issue.restId).toBe(7_231_630_546);
    expect(twelve?.comments?.map((each) => each.id)).toStrictEqual([8_019_155_815]);
    expect(twelve?.blockers).toStrictEqual([{ number: 5, open: true, labels: ['stage:red'] }]);
    expect(found.get(13)?.blockers).toBeUndefined();
    expect(found.has(99)).toBe(false);
  });

  it('[GQR-05] a comment whose id cannot be held exactly drops the comment list of its item, so the item falls back to REST (exceptional)', () => {
    const odd = issue(12, { comments: { totalCount: 1, nodes: [comment('99999999999999999')] } });
    const items = heldItemsOf(partialAnswer({ i12: odd }), [12], TRUST, () => undefined);
    expect(items?.get(12)?.comments).toBeUndefined();
  });

  it('[GQR-06] the runner gives the data of a GraphQL answer with exit code 1 when the call allows a partial answer (valid)', async () => {
    const stdout = partialAnswer({ i12: issue(12) });
    const run = runnerOf({
      command: ['gh'],
      bodyFolder: '/none',
      exec: execOf(1, stdout),
      timeout: 1000,
    });
    const reader = heldReader(run, 'o/r', TRUST);
    const items = await settled(reader.heldItems([12, 99]));
    expect(typeof items === 'string' ? items : [...items.keys()]).toStrictEqual([12]);
    expect(reader.nodeOf(8_019_155_815)).toBe(`IC_${BIG}`);
  });

  it('[GQR-07] without the partial option, or with no data, exit code 1 stays a failure (invalid)', async () => {
    const stdout = partialAnswer({ i12: issue(12) });
    const plain = runnerOf({
      command: ['gh'],
      bodyFolder: '/none',
      exec: execOf(1, stdout),
      timeout: 1000,
    });
    expect(await settled(plain(['api', 'graphql'], { write: false }))).toBe('failure');
    const empty = runnerOf({
      command: ['gh'],
      bodyFolder: '/none',
      exec: execOf(1, JSON.stringify({ data: null, errors: [] })),
      timeout: 1000,
    });
    expect(await settled(empty(['api', 'graphql'], { write: false, partial: true }))).toBe(
      'failure',
    );
  });

  it('[GQR-08] a partial answer with no repository fails the held read as unreadable (exceptional)', async () => {
    const stdout = JSON.stringify({ data: { repository: null }, errors: [{ type: 'NOT_FOUND' }] });
    const run = runnerOf({
      command: ['gh'],
      bodyFolder: '/none',
      exec: execOf(1, stdout),
      timeout: 1000,
    });
    expect(await settled(heldReader(run, 'o/r', TRUST).heldItems([12]))).toBe('failure');
  });
});
