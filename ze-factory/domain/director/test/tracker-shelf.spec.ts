import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { dropOf, shelfOf } from '../src/tracker-shelf.ts';

const known = (id: number): number | undefined => (id === 501 ? 12 : undefined);

describe('the shelf of the shared reads: unit tests generated from this BDD description: Given the kept reads of one request kind and a write to the tracker, When a reader asks for a kept entry or a write ends, Then an entry is fresh only within its age, an entry of another call is never forgotten by a late failure, and a write names the item it drops: its number, the item of a known comment, the item of a claim ref, or all', () => {
  it('[TSL-01] an entry is fresh within its age, and a drop of its item removes it (valid)', () => {
    const shelf = shelfOf<string>();
    const entry = { item: 12, at: 100, read: Promise.resolve(ok('a')) };
    shelf.keep('12', entry);
    expect(shelf.fresh('12', 150, 100)).toBe(entry);
    expect(shelf.fresh('12', 200, 100)).toBeUndefined();
    shelf.dropItem(13);
    expect(shelf.size()).toBe(1);
    shelf.dropItem(12);
    expect(shelf.size()).toBe(0);
  });

  it('[TSL-02] a write names its number, a known comment, or a claim ref (valid)', () => {
    expect(dropOf('postComment', [12, 'body'], known)).toBe(12);
    expect(dropOf('editComment', [501, 'body'], known)).toBe(12);
    expect(dropOf('createRef', ['claim/code-review-44', 'sha'], known)).toBe(44);
    expect(dropOf('deleteRef', ['refs/heads/claim/red-7'], known)).toBe(7);
  });

  it('[TSL-03] an unknown comment, an odd ref and a write with no number drop all (invalid)', () => {
    expect(dropOf('deleteComment', [999], known)).toBe('all');
    expect(dropOf('editComment', ['x'], known)).toBe('all');
    expect(dropOf('createRef', ['claim/plan'], known)).toBe('all');
    expect(dropOf('fileIssue', [{ title: 't' }], known)).toBe('all');
    expect(dropOf('setVerdictStatus', ['abc', 'success'], known)).toBe('all');
    expect(dropOf('addLabel', [1.5, 'x'], known)).toBe('all');
  });

  it('[TSL-04] a late forget of an entry that was replaced keeps the new entry, and clear empties the shelf (exceptional)', () => {
    const shelf = shelfOf<string>();
    const old = { item: 1, at: 0, read: Promise.resolve(ok('old')) };
    const fresh = { item: 1, at: 5, read: Promise.resolve(ok('new')) };
    shelf.keep('1', old);
    shelf.keep('1', fresh);
    shelf.forget('1', old);
    expect(shelf.fresh('1', 6, 100)).toBe(fresh);
    shelf.clear();
    expect(shelf.size()).toBe(0);
  });
});
