import { describe, expect, it } from '@rstest/core';
import type { BodyEdit, ReviewThread } from '@better-effect/zf-model';
import {
  boundHistory,
  boundThreads,
  cutText,
  INPUT_FILE_LIMIT,
  sizeOf,
} from '../src/input-bounds.ts';

const AT = '2026-12-18T10:00:00Z';

function thread(n: number, isResolved: boolean, bodyLength = 10, comments = 1): ReviewThread {
  const body = 'x'.repeat(bodyLength);
  const comment = { author: 'bot', body, createdAt: AT };
  return {
    id: `PRRT_${String(n)}`,
    isResolved,
    path: 'src/a.ts',
    first: comment,
    recent: Array.from({ length: comments }, () => comment),
  };
}

function edit(n: number, length: number): BodyEdit {
  return {
    editedAt: `2026-12-${String(10 + n).padStart(2, '0')}T10:00:00Z`,
    text: String(n).repeat(length),
  };
}

describe('input bounds: unit tests generated from this BDD description: Given the review threads of a PR and the saved body texts of an issue, When the input files are bound to a byte limit, Then a small file stays whole, long bodies are cut with a marker, a big thread list loses text but never an id or a resolved flag, and a big history keeps the creation entry and the newest edits and says that edits are missing', () => {
  it('[WOIB-01] a small list of threads stays whole and is not truncated (valid)', () => {
    const threads = [thread(1, false), thread(2, true)];
    expect(boundThreads(threads)).toStrictEqual({ totalCount: 2, truncated: false, threads });
  });

  it('[WOIB-02] a long body is cut with a marker that counts the characters left out (valid)', () => {
    expect(cutText('abcdef', 4)).toBe('abcd\n[cut: 2 more characters]');
    expect(cutText('abcd', 4)).toBe('abcd');
    const bound = boundThreads([thread(1, false, 5000)]);
    expect(bound.truncated).toBe(false);
    expect(bound.threads[0]?.first?.body.endsWith('[cut: 3000 more characters]')).toBe(true);
    expect(bound.threads[0]?.recent?.[0]?.body.endsWith('[cut: 4000 more characters]')).toBe(true);
  });

  it('[WOIB-03] a thread list over the limit drops the text of resolved threads first and keeps the open ones whole (valid)', () => {
    const resolved = Array.from({ length: 120 }, (_unused, n) => thread(n, true, 1000, 20));
    const open = thread(500, false, 50, 2);
    const bound = boundThreads([...resolved, open]);
    expect(bound.truncated).toBe(true);
    expect(sizeOf({ totalCount: bound.totalCount, threads: bound.threads })).toBeLessThanOrEqual(
      INPUT_FILE_LIMIT,
    );
    expect(bound.threads.at(-1)).toMatchObject({
      id: 'PRRT_500',
      isResolved: false,
      recent: open.recent,
    });
    expect(bound.threads[0]).toStrictEqual({ id: 'PRRT_0', isResolved: true, path: 'src/a.ts' });
  });

  it('[WOIB-04] a thread list that is still over the limit keeps a short first comment, and then only the id and the flag of every thread (exceptional)', () => {
    const many = Array.from({ length: 1500 }, (_unused, n) => thread(n, n % 2 === 0, 1000, 20));
    const short = boundThreads(many);
    expect(short.truncated).toBe(true);
    expect(short.threads).toHaveLength(1500);
    expect(short.threads.every((view) => view.recent === undefined)).toBe(true);
    const huge = Array.from({ length: 6000 }, (_unused, n) => thread(n, n % 3 === 0, 1000, 20));
    const ids = boundThreads(huge);
    expect(ids.threads).toHaveLength(6000);
    expect(ids.threads.every((view) => view.first === undefined && view.path === undefined)).toBe(
      true,
    );
    expect(ids.threads.map((view) => [view.id, view.isResolved])).toStrictEqual(
      huge.map((each) => [each.id, each.isResolved]),
    );
  });

  it('[WOIB-05] a small history stays whole, and an empty history with no total is not truncated (valid)', () => {
    const edits = [edit(1, 10), edit(2, 10)];
    expect(boundHistory(2, edits)).toStrictEqual({ totalCount: 2, truncated: false, edits });
    expect(boundHistory(0, [])).toStrictEqual({ totalCount: 0, truncated: false, edits: [] });
  });

  it('[WOIB-06] a history over the limit keeps the creation entry and the newest edits that fit, oldest first (valid)', () => {
    const edits = Array.from({ length: 20 }, (_unused, n) => edit(n, 30_000));
    const bound = boundHistory(20, edits);
    expect(bound.truncated).toBe(true);
    expect(bound.edits[0]).toStrictEqual(edits[0]);
    expect(bound.edits.at(-1)).toStrictEqual(edits[19]);
    expect(bound.edits.length).toBeLessThan(20);
    expect(
      sizeOf({ totalCount: bound.totalCount, truncated: bound.truncated, edits: bound.edits }),
    ).toBeLessThanOrEqual(INPUT_FILE_LIMIT);
    expect(bound.edits.map((each) => each.editedAt)).toStrictEqual(
      bound.edits.map((each) => each.editedAt).toSorted(),
    );
  });

  it('[WOIB-07] a read that returned fewer edits than the total says truncated even when all of them fit (exceptional)', () => {
    expect(boundHistory(100, [edit(1, 10), edit(2, 10)]).truncated).toBe(true);
    expect(boundHistory(5, []).truncated).toBe(true);
  });

  it('[WOIB-08] a creation entry over half of the limit is cut with a marker and counts as truncated (exceptional)', () => {
    const bound = boundHistory(1, [edit(1, 400_000)]);
    expect(bound.truncated).toBe(true);
    expect(bound.edits[0]?.text).toContain('[cut: ');
    expect(sizeOf({ totalCount: 1, edits: bound.edits })).toBeLessThanOrEqual(INPUT_FILE_LIMIT);
  });
});
