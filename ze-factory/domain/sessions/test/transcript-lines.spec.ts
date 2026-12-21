import { describe, expect, it } from '@rstest/core';
import {
  TRANSCRIPT_CAP,
  capLines,
  linesOfText,
  mergeTranscript,
  newLinesOf,
} from '../src/transcript-lines.ts';

function numbered(from: number, to: number): readonly string[] {
  return Array.from({ length: to - from + 1 }, (_, index) => `line ${String(from + index)}`);
}

describe('transcript lines: unit tests generated from this BDD description: Given the screen of a session that is read again and again and the last read of its history, When the new lines of a screen are cut off against the last screen and the last read is merged into the saved lines, Then a screen that did not move adds nothing, a screen that scrolled adds the lines that came in at the bottom, a screen that was redrawn in one place adds nothing, a screen with no overlap adds all its lines, the saved lines and a longer history make the history, the saved lines and the last screen make one list with no repeated lines, and a list over the cap keeps the last lines and says that it was cut', () => {
  it('[ADTL-01] the text is cut into lines and the empty lines at the end are dropped (valid)', () => {
    expect(linesOfText('a\n\nb\n\n  \n')).toStrictEqual(['a', '', 'b']);
    expect(linesOfText('')).toStrictEqual([]);
  });

  it('[ADTL-02] a screen that did not move adds no line (valid)', () => {
    const screen = numbered(1, 40);
    expect(newLinesOf(screen, screen)).toStrictEqual([]);
  });

  it('[ADTL-03] a screen that scrolled by three lines adds the three lines that came in (valid)', () => {
    expect(newLinesOf(numbered(1, 40), numbered(4, 43))).toStrictEqual(numbered(41, 43));
  });

  it('[ADTL-04] a screen with one changed line, like a spinner, adds nothing (valid)', () => {
    const before = [...numbered(1, 39), 'spinner 1s'];
    const after = [...numbered(1, 39), 'spinner 2s'];
    expect(newLinesOf(before, after)).toStrictEqual([]);
  });

  it('[ADTL-05] a scrolled screen with a fixed footer adds the lines that came in above the footer and not the footer (valid)', () => {
    const before = [...numbered(1, 38), 'footer a', 'footer b'];
    const after = [...numbered(3, 38), 'new a', 'new b', 'footer a', 'footer b'];
    expect(newLinesOf(before, after)).toStrictEqual(['new a', 'new b']);
  });

  it('[ADTL-06] a screen with no line in common with the last screen adds all its lines (valid)', () => {
    expect(newLinesOf(numbered(1, 10), numbered(101, 110))).toStrictEqual(numbered(101, 110));
  });

  it('[ADTL-07] no last screen adds all the lines, and an empty screen adds none (invalid)', () => {
    expect(newLinesOf([], numbered(1, 3))).toStrictEqual(numbered(1, 3));
    expect(newLinesOf(numbered(1, 3), [])).toStrictEqual([]);
    expect(newLinesOf(numbered(1, 3), ['', '  '])).toStrictEqual([]);
  });

  it('[ADTL-08] blank lines alone never make an overlap (exceptional)', () => {
    const before = ['', '', 'x'];
    const after = ['', '', '', 'y', 'z'];
    expect(newLinesOf(before, after)).toStrictEqual(after);
  });

  it('[ADTL-09] nothing saved before gives the last read as it is (valid)', () => {
    expect(mergeTranscript([], ['a', 'b', ''])).toStrictEqual(['a', 'b']);
  });

  it('[ADTL-10] a history that holds the saved lines replaces them, so the history is whole (valid)', () => {
    const saved = numbered(100, 160);
    const history = numbered(1, 200);
    expect(mergeTranscript(saved, history)).toStrictEqual(history);
  });

  it('[ADTL-11] saved lines and a last screen that went on from them make one list with no repeated lines (valid)', () => {
    const saved = numbered(1, 100);
    const screen = numbered(80, 130);
    expect(mergeTranscript(saved, screen)).toStrictEqual(numbered(1, 130));
  });

  it('[ADTL-12] saved lines and a last screen with nothing in common are joined (valid)', () => {
    const saved = numbered(1, 10);
    const screen = numbered(51, 60);
    expect(mergeTranscript(saved, screen)).toStrictEqual([...saved, ...screen]);
  });

  it('[ADTL-13] a last screen that equals the end of the saved lines adds nothing (exceptional)', () => {
    const saved = numbered(1, 100);
    expect(mergeTranscript(saved, numbered(61, 100))).toStrictEqual(saved);
  });

  it('[ADTL-14] a list over the cap keeps the last lines and says it was cut, and a list at the cap is whole (valid)', () => {
    const lines = numbered(1, TRANSCRIPT_CAP + 5);
    const cut = capLines(lines, TRANSCRIPT_CAP);
    expect(cut.cut).toBe(true);
    expect(cut.lines).toHaveLength(TRANSCRIPT_CAP);
    expect(cut.lines[0]).toBe('line 6');
    expect(capLines(numbered(1, 3), 3)).toStrictEqual({ lines: numbered(1, 3), cut: false });
  });
});
