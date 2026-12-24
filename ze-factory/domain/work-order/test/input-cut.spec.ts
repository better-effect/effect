import { describe, expect, it } from '@rstest/core';
import { INPUT_FILE_LIMIT, sizeOf } from '../src/input-bounds.ts';
import {
  byteLength,
  cutJSONList,
  cutNote,
  cutTail,
  ITEM_BODY_CUT,
  LOG_LINE_MAX,
  logTail,
  shortened,
} from '../src/input-cut.ts';

interface Item {
  readonly id: number;
  readonly body: string;
}

function items(count: number, length: number): readonly Item[] {
  return Array.from({ length: count }, (_unused, id) => ({ id, body: 'x'.repeat(length) }));
}

describe('input cut: unit tests generated from this BDD description: Given the text of an input file or a list of items of the tracker, When the text or list is cut to the limit of an input file, Then a list under the limit is kept whole with truncated false, a list over the limit has its bodies cut first and then keeps the first item and the newest items that fit with totalCount and truncated true, a text over the limit ends with a cut line that counts the bytes left out, a log keeps its last 1200 lines and cuts a line at 2000 characters, an empty list is a valid list, and a list of 300 comments of 1500 bytes is measured as the real nested file so that it stays under the limit (WOIC-06)', () => {
  it('[WOIC-01] a list under the limit keeps all items and truncated false (valid)', () => {
    const list = items(3, 10);
    expect(cutJSONList('comments', list, shortened)).toStrictEqual({
      value: { totalCount: 3, truncated: false, comments: list },
      truncated: false,
    });
  });

  it('[WOIC-02] a list over the limit cuts the bodies first, and says truncated (invalid)', () => {
    const cut = cutJSONList('comments', items(9, 30_000), shortened);
    expect(cut.truncated).toBe(true);
    expect(cut.value['totalCount']).toBe(9);
    expect(cut.value['truncated']).toBe(true);
    const kept = cut.value['comments'];
    expect(Array.isArray(kept) ? kept : []).toHaveLength(9);
    expect(sizeOf(cut.value)).toBeLessThanOrEqual(INPUT_FILE_LIMIT);
    expect(JSON.stringify(cut.value)).toContain(
      `[cut: ${String(30_000 - ITEM_BODY_CUT)} more characters]`,
    );
  });

  it('[WOIC-03] a list that is too big even with short bodies keeps the first item and the newest items that fit (invalid)', () => {
    const cut = cutJSONList('comments', items(40, 15_000), shortened);
    const kept = cut.value['comments'];
    const ids = (Array.isArray(kept) ? kept : []).map((item: Item) => item.id);
    expect(cut.truncated).toBe(true);
    expect(cut.value['totalCount']).toBe(40);
    expect(ids[0]).toBe(0);
    expect(ids.at(-1)).toBe(39);
    expect(ids.length).toBeLessThan(40);
    expect(ids.length).toBeGreaterThan(5);
    expect(sizeOf(cut.value)).toBeLessThanOrEqual(INPUT_FILE_LIMIT);
  });

  it('[WOIC-04] a text over the limit ends with the cut line that counts the bytes left out (invalid)', () => {
    const cut = cutTail('a'.repeat(120), 100, 'read the rest in a scratch worktree');
    expect(cut.truncated).toBe(true);
    expect(cut.left).toBe(20);
    expect(cut.text).toBe(
      `${'a'.repeat(100)}\n[cut: 20 more bytes; read the rest in a scratch worktree]\n`,
    );
    expect(cutNote(cut.left)).toBe(' (cut: 20 bytes left out; see the last line of the file)');
  });

  it('[WOIC-05] a text that is exactly at the limit stays whole, and a multi-byte character is never split (valid)', () => {
    expect(cutTail('a'.repeat(100), 100, 'w')).toStrictEqual({
      text: 'a'.repeat(100),
      truncated: false,
      left: 0,
    });
    const cut = cutTail('é'.repeat(60), 101, 'w');
    expect(cut.text.startsWith('é'.repeat(50))).toBe(true);
    expect(cut.text).not.toContain('�');
    expect(byteLength('é')).toBe(2);
  });

  it('[WOIC-06] a failed log keeps its last 1200 lines, more than the tracker port gives,, and a line of one megabyte is cut at 2000 characters (exceptional)', () => {
    const lines = Array.from({ length: 2000 }, (_unused, at) => `line ${String(at + 1)}`);
    const kept = logTail(lines.join('\n')).split('\n');
    expect(kept).toHaveLength(1200);
    expect(kept[0]).toBe('line 801');
    const huge = logTail(`${'z'.repeat(1_000_000)}\nend`).split('\n');
    expect(huge[0]).toBe(`${'z'.repeat(LOG_LINE_MAX)} [cut]`);
    expect(huge[1]).toBe('end');
  });

  it('[WOIC-07] an empty list is a valid list with totalCount 0 (valid)', () => {
    expect(cutJSONList('reviews', [], shortened)).toStrictEqual({
      value: { totalCount: 0, truncated: false, reviews: [] },
      truncated: false,
    });
  });

  it('[WOIC-08] the real serialized list stays under the limit for 300 items of 1500 bytes and for 150 items of 2000 bytes (exceptional)', () => {
    for (const [count, length] of [
      [300, 1500],
      [150, 2000],
    ] as const) {
      const cut = cutJSONList('comments', items(count, length), shortened);
      const kept = cut.value['comments'];
      expect(cut.truncated).toBe(true);
      expect(cut.value['totalCount']).toBe(count);
      expect(Array.isArray(kept) ? kept.length : count).toBeLessThan(count);
      expect(byteLength(JSON.stringify(cut.value, undefined, 2))).toBeLessThanOrEqual(
        INPUT_FILE_LIMIT,
      );
    }
  });
});
