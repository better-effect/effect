import { describe, expect, it } from '@rstest/core';
import {
  TRANSCRIPT_CAP,
  capLines,
  linesOfText,
  mergeTranscript,
  newLinesOf,
} from '../src/transcript-lines.ts';

const HEADER = [
  '╭──────────────────────────────────────────────╮',
  '│ >_ OpenAI Codex (v0.12.0)                    │',
  '│                                              │',
  '│ model:     GPT-6-Luna high   /model to change│',
  '│ directory: ~/room                            │',
  '╰──────────────────────────────────────────────╯',
  '',
  '  Tip: use /status to see the limits',
  '',
];
const PROMPT = '› Ask Codex to do anything';
const FOOTER = '  GPT-6-Luna high fast · ~/room · build';

function worked(from: number, to: number): readonly string[] {
  return Array.from(
    { length: to - from + 1 },
    (_, index) => `• Ran pnpm nx test step ${String(from + index)}`,
  );
}

function outputs(from: number, to: number): readonly string[] {
  return Array.from({ length: to - from + 1 }, (_, index) => `out ${String(from + index)}`);
}

function timerScreen(scrolled: number, seconds: number, rows: number): readonly string[] {
  return [
    ...outputs(1 + scrolled, rows + scrolled),
    '',
    `• Working (${String(seconds)}s • esc to interrupt)`,
    '',
    PROMPT,
    FOOTER,
  ];
}

function collected(screens: readonly (readonly string[])[]): readonly string[] {
  const file: string[] = [];
  let previous: readonly string[] = [];
  for (const screen of screens) {
    file.push(...newLinesOf(previous, screen));
    previous = screen;
  }
  return file;
}

function numbered(from: number, to: number): readonly string[] {
  return Array.from({ length: to - from + 1 }, (_, index) => `line ${String(from + index)}`);
}

describe('transcript lines: unit tests generated from this BDD description: Given the screen of a session that is read again and again and the last read of its history, When the new lines of a screen are cut off against the last screen and the last read is merged into the saved lines, Then a screen that did not move adds nothing, a screen that scrolled adds the lines that came in at the bottom, a screen that was redrawn in one place adds nothing, a screen with output above a changing timer line and a fixed footer keeps every output line once and does not add the timer line again, a screen with no overlap adds all its lines, a last read that holds every saved line makes the history, a last screen that only repeats the header never drops the saved lines, the saved lines and the last screen make one list with no repeated lines, and a list over the cap keeps the last lines and says that it was cut', () => {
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

  it('[ADTL-10] a history that holds every saved line in order, with the repeated header, blank and prompt lines of a TUI, replaces them, so the history is whole (valid)', () => {
    const saved = [...HEADER, ...worked(1, 30), '', PROMPT, FOOTER];
    const history = [
      ...HEADER,
      ...worked(1, 30),
      '',
      PROMPT,
      FOOTER,
      ...worked(31, 60),
      '',
      PROMPT,
      FOOTER,
    ];
    expect(mergeTranscript(saved, history)).toStrictEqual(history);
  });

  it('[ADTL-15] a last read that is only the last screen and starts with the same header as the first screen keeps all the saved work lines and adds what is new (valid)', () => {
    const saved = [...HEADER, ...worked(1, 30)];
    const screen = [...HEADER, '', '', '', PROMPT, FOOTER];
    expect(mergeTranscript(saved, screen)).toStrictEqual([...saved, '', '', '', PROMPT, FOOTER]);
  });

  it('[ADTL-16] a last screen with the header, some of the last saved work lines and new lines adds only the new lines (valid)', () => {
    const saved = [...HEADER, ...worked(1, 30)];
    const screen = [...HEADER, ...worked(23, 40), '', PROMPT, FOOTER];
    expect(mergeTranscript(saved, screen)).toStrictEqual([
      ...saved,
      ...worked(31, 40),
      '',
      PROMPT,
      FOOTER,
    ]);
  });

  it('[ADTL-17] a last read that misses one saved line is not taken as the whole history (invalid)', () => {
    const saved = [...HEADER, ...worked(1, 30)];
    const history = [...HEADER, ...worked(2, 40)];
    const merged = mergeTranscript(saved, history);
    expect(merged.slice(0, saved.length)).toStrictEqual(saved);
    expect(merged.filter((line) => line === worked(5, 5)[0])).toHaveLength(1);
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

  it('[ADTL-18] a screen with output scrolling by 1, 3 or 10 lines per tick above a changing timer line and a fixed prompt and footer keeps every output line once and in order (valid)', () => {
    for (const step of [1, 3, 10]) {
      const ticks = 8;
      const screens = Array.from({ length: ticks }, (_, tick) =>
        timerScreen(tick * step, tick, 30),
      );
      const kept = collected(screens).filter((line) => line.startsWith('out '));
      expect(kept).toStrictEqual(outputs(1, 30 + step * (ticks - 1)));
    }
  });

  it('[ADTL-19] the timer line that changes in place is not added again at each tick (valid)', () => {
    const screens = Array.from({ length: 6 }, (_, tick) => timerScreen(tick * 3, tick, 30));
    const kept = collected(screens);
    expect(kept.filter((line) => line.includes('Working'))).toHaveLength(1);
    expect(kept.filter((line) => line === PROMPT)).toHaveLength(1);
  });

  it('[ADTL-20] a timer line with a changed verb and a header that never moves still lose no output line (valid)', () => {
    const screens = Array.from({ length: 6 }, (_, tick) => [
      ...HEADER,
      ...outputs(1 + tick * 2, 20 + tick * 2),
      '',
      `${'✻✳✶'[tick % 3] ?? '✻'} ${tick % 2 === 0 ? 'Pondering' : 'Cogitating'}… (${String(tick * 7)}s · ↑ ${String(tick)}.2k tokens · esc to interrupt)`,
      '',
      PROMPT,
      FOOTER,
    ]);
    const kept = collected(screens).filter((line) => line.startsWith('out '));
    expect(kept).toStrictEqual(outputs(1, 30));
  });

  it('[ADTL-21] output that appears while the timer line vanishes is kept (exceptional)', () => {
    const before = [...outputs(1, 20), '', 'Working (4s)'];
    const after = [...outputs(3, 20), 'out 21', 'out 22', '› done'];
    expect(newLinesOf(before, after)).toStrictEqual(['out 21', 'out 22', '› done']);
  });

  it('[ADTL-22] a screen that does not scroll and only has a new timer value adds nothing (exceptional)', () => {
    expect(newLinesOf(timerScreen(0, 1, 30), timerScreen(0, 2, 30))).toStrictEqual([]);
  });
});
