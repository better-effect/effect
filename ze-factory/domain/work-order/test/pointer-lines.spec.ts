import { describe, expect, it } from '@rstest/core';
import { sampleOrder } from '@better-effect/zf-testkit';
import { pointerLines, SEARCH_LINES } from '../src/pointer-lines.ts';

describe('pointer-lines: unit tests generated from this BDD description: Given an order, When the part about the code is written, Then the files of the diff and of the issue stand in two lists with lines, note and spec (PLN-01), an empty list has no title (PLN-02), and an order with no pointers has no such part (PLN-03)', () => {
  it('[PLN-01] both lists, the root folder of the paths and the rules for a search (valid)', () => {
    const base = sampleOrder();
    const text = pointerLines({
      ...base,
      worktree: null,
      pointers: [
        { path: 'a/src/x.ts', from: 'diff', ranges: ['1-4', '9'], spec: 'a/test/x.spec.ts' },
        { path: 'a/new.ts', from: 'issue', ranges: [], note: 'no such file yet' },
      ],
    }).join('\n');
    expect(text).toContain(`Each path is relative to \`${base.mainClone}\`.`);
    expect(text).toContain('- `a/src/x.ts`: lines 1-4, 9; spec `a/test/x.spec.ts`');
    expect(text).toContain('- `a/new.ts` (no such file yet)');
    expect(text.endsWith(SEARCH_LINES.join('\n'))).toBe(true);
  });

  it('[PLN-02] a list with no file has no title (exceptional)', () => {
    const lines = pointerLines({
      ...sampleOrder(),
      pointers: [{ path: 'a.ts', from: 'issue', ranges: [] }],
    });
    expect(lines.join('\n')).not.toContain('files of the diff');
  });

  it('[PLN-03] an order of an older director with no pointers gives nothing (invalid)', () => {
    expect(pointerLines(sampleOrder())).toStrictEqual([]);
  });
});
