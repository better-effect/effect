import { describe, expect, it } from '@rstest/core';
import { anchorsOf, driftOf, hunksOf, listingOf } from '../src/index.ts';

const FILE = 'src/a.ts';

function driftFor(text: string, diff: string, onMain = true): ReturnType<typeof driftOf> {
  return driftOf(anchorsOf(text, FILE), hunksOf(diff), onMain);
}

describe('drift of a planned file: unit tests generated from this BDD description: Given the lines that a plan names in a file and the diff of that file on main, When the drift is read, Then a line below an added or a removed block has its new number (PBD-01), a line inside a changed block has other text (PBD-02), an insert inside a range changes the range and one at its edge does not (PBD-03), a deleted file is gone and a file with no named line has other text (PBD-04), the anchors are read once each and only for the asked file (PBD-05), and a file of a heading is listed while a file of a code span is cited, unless the plan has no file heading (PBD-06)', () => {
  it('[PBD-01] a line below other changes has its new number (valid)', () => {
    const diff = '@@ -10,0 +11,6 @@\n+x\n@@ -20,3 +26 @@\n-y\n@@ -90 +94 @@\n-z\n';
    expect(driftFor('`src/a.ts:50` and `src/a.ts:60-62` and `src/a.ts:3`', diff)).toStrictEqual({
      kind: 'anchors-hold',
      moved: [
        'src/a.ts:50 is now src/a.ts:54 (same text)',
        'src/a.ts:60-62 is now src/a.ts:64-66 (same text)',
      ],
    });
  });

  it('[PBD-02] a line inside a changed or removed block has other text (invalid)', () => {
    expect(driftFor('`src/a.ts:21` `src/a.ts:5`', '@@ -20,3 +20,0 @@\n')).toStrictEqual({
      kind: 'text-changed',
      lines: ['21'],
    });
  });

  it('[PBD-03] an insert inside a range changes it, and an insert after its last line does not (exceptional)', () => {
    expect(driftFor('`src/a.ts:4-8`', '@@ -5,0 +6,2 @@\n').kind).toBe('text-changed');
    expect(driftFor('`src/a.ts:4-8`', '@@ -8,0 +9,2 @@\n')).toStrictEqual({
      kind: 'anchors-hold',
      moved: [],
    });
  });

  it('[PBD-04] a deleted file is gone, and a file with no named line or no hunk has other text (invalid)', () => {
    expect(driftFor('`src/a.ts:4`', '@@ -1,9 +0,0 @@\n', false)).toStrictEqual({ kind: 'gone' });
    expect(driftFor('`src/a.ts`', '@@ -5,0 +6,2 @@\n')).toStrictEqual({
      kind: 'text-changed',
      lines: [],
    });
    expect(driftFor('`src/a.ts:4`', '')).toStrictEqual({ kind: 'text-changed', lines: [] });
  });

  it('[PBD-05] the anchors are read once each, in order, and only for the asked file (valid)', () => {
    const text = '### src/a.ts:12\n`src/a.ts:3-5`, `src/a.ts:12`, `other/src/a.ts:9`, src/a.ts';
    expect(anchorsOf(text, FILE)).toStrictEqual([
      { path: FILE, first: 3, last: 5 },
      { path: FILE, first: 12, last: 12 },
    ]);
  });

  it('[PBD-06] a heading lists a file and a code span cites it, and with no file heading each named file is listed (valid)', () => {
    const changed = ['src/a.ts', 'src/b.ts', 'src/c.ts'];
    const tracked = new Set(changed);
    const text = '## How\n\n#### 2. `src/a.ts` (edit, GREEN)\n\nIt calls `src/b.ts:4`.\n';
    expect(listingOf(text, changed, tracked)).toStrictEqual({
      listed: ['src/a.ts'],
      cited: ['src/b.ts'],
    });
    expect(listingOf('The change is in `src/b.ts`.', changed, tracked)).toStrictEqual({
      listed: ['src/b.ts'],
      cited: [],
    });
  });
});
