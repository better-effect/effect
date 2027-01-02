import { describe, expect, it } from '@rstest/core';
import { DAY_MS, HOUR_MS, isoOf } from '@better-effect/zf-model';
import type { PathEntry } from '../src/entries.ts';
import { DEFAULT_OPTIONS } from '../src/options.ts';
import { candidatesOf, heldOf, pagesOf } from '../src/pages.ts';
import type { Hold, HoldState, PageCount } from '../src/pages.ts';
import { comment } from './support/notes.ts';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const ago = (hours: number): string => isoOf(NOW - hours * HOUR_MS);

let comments = 8000;

function entry(page: string | undefined, issue: number, hours = 1, missing = 'm'): PathEntry {
  return { page, kind: 'guess', missing, issue, comment: ++comments, at: ago(hours) };
}

const threeOf = (page: string, hours = 1): readonly PathEntry[] =>
  [1, 2, 3].map((issue) => entry(page, issue, hours));

interface Change {
  readonly page: string;
  readonly hours: number;
}

function state(over: Partial<HoldState> = {}, changes: readonly Change[] = []): HoldState {
  return {
    holds: new Map<string, Hold>(),
    now: NOW,
    options: DEFAULT_OPTIONS,
    changedSince: (time) =>
      new Set(changes.filter((c) => NOW - c.hours * HOUR_MS > time).map((c) => c.page)),
    ...over,
  };
}

const counted = (entries: readonly PathEntry[], at: HoldState = state()): readonly string[] =>
  candidatesOf({ ...at, entries }).map((found) => found.page);

const holdOf = (word: Hold['word'], hours: number): Hold => ({ word, at: NOW - hours * HOUR_MS });

function candidate(page: string): PageCount {
  return { page, issues: 3, entries: 3, kinds: { guess: 3, search: 0, stop: 0 }, samples: [] };
}

function listOf(
  pages: readonly string[],
  over: {
    existing?: readonly string[];
    changed?: readonly string[];
    holds?: Map<string, Hold>;
  } = {},
) {
  return pagesOf({
    ...state(over.holds === undefined ? {} : { holds: over.holds }),
    candidates: pages.map(candidate),
    existing: new Set(over.existing ?? pages),
    changed: new Set(over.changed ?? []),
  });
}

const numbered = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, at) => `tasks/p${String(at)}.md`);

describe('the pages of a pass: unit tests generated from the cases of #5290', () => {
  it('[PPG-01] 3 issues give a page, 2 issues none and 5 entries of one issue none (valid, invalid)', () => {
    const entries = [
      ...threeOf('tasks/three.md'),
      entry('tasks/two.md', 1),
      entry('tasks/two.md', 2),
      ...Array.from({ length: 5 }, () => entry('tasks/one.md', 1)),
      ...[1, 2, 3].map((issue) => entry(undefined, issue)),
    ];
    expect(counted(entries)).toStrictEqual(['tasks/three.md']);
  });

  it('[PPG-02] the page with the most issues is first, then the entries decide, then the name (valid)', () => {
    const entries = [
      ...threeOf('tasks/b.md'),
      ...threeOf('tasks/a.md'),
      ...threeOf('tasks/more-entries.md'),
      entry('tasks/more-entries.md', 1),
      ...threeOf('tasks/more-issues.md'),
      entry('tasks/more-issues.md', 4),
    ];
    expect(counted(entries)).toStrictEqual([
      'tasks/more-issues.md',
      'tasks/more-entries.md',
      'tasks/a.md',
      'tasks/b.md',
    ]);
  });

  it('[PPG-03] 12 pages give 10, and rest is 2 (valid)', () => {
    const list = listOf(numbered(12));
    expect(list.take).toHaveLength(10);
    expect(list.rest).toBe(2);
  });

  it('[PPG-04] each of the five words of a marker holds its page, and a word in the middle of a line does not (valid, invalid)', () => {
    const body = [
      'POLISH until=2026-12-27T00:00:00Z fix=1',
      'fix ai-sdlc/tasks/a.md: done (https://x)',
      'watch tasks/b.md: one time',
      'ask tasks/c.md: a question',
      'not-process tasks/d.md: code',
      'dropped tasks/e.md: old',
      'the note says fix tasks/f.md: no',
    ].join('\n');
    const at = ago(1);
    const holds = heldOf(
      [comment(body, { createdAt: at, updatedAt: at })],
      [{ page: 'tasks/r.md', at: ago(2) }],
      'ai-sdlc',
    );
    expect(
      [...holds]
        .map(([page, hold]) => `${page} ${hold.word}`)
        .toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual([
      'tasks/a.md fix',
      'tasks/b.md watch',
      'tasks/c.md ask',
      'tasks/d.md not-process',
      'tasks/e.md dropped',
      'tasks/r.md read',
    ]);
    const entries = [...threeOf('tasks/a.md'), ...threeOf('tasks/f.md')];
    expect(counted(entries, state({ holds }))).toStrictEqual(['tasks/f.md']);
  });

  it('[PPG-05] a hold ends with a change on main after it and after 14 days, and a change before it ends nothing (valid, invalid)', () => {
    const page = 'tasks/a.md';
    const held = state({ holds: new Map([[page, holdOf('fix', 48)]]) }, [{ page, hours: 90 }]);
    expect(counted(threeOf(page), held)).toStrictEqual([]);
    const moved = state({ holds: new Map([[page, holdOf('fix', 48)]]) }, [{ page, hours: 24 }]);
    expect(counted(threeOf(page), moved)).toStrictEqual([page]);
    const days = (count: number) =>
      state({ holds: new Map([[page, holdOf('fix', (count * DAY_MS) / HOUR_MS)]]) });
    expect(counted(threeOf(page), days(13))).toStrictEqual([]);
    expect(counted(threeOf(page), days(15))).toStrictEqual([page]);
  });

  it('[PPG-06] an untrusted POLISH comment holds nothing (invalid)', () => {
    const body = 'POLISH until=2026-12-27T00:00:00Z\nfix tasks/a.md: done';
    expect(heldOf([comment(body, { trusted: false })], [], 'ai-sdlc').size).toBe(0);
  });

  it('[PPG-07] an entry of yesterday does not count when the page changed today, and an entry of today counts when it changed two days ago (valid, invalid)', () => {
    const page = 'tasks/a.md';
    expect(counted(threeOf(page, 30), state({}, [{ page, hours: 2 }]))).toStrictEqual([]);
    expect(counted(threeOf(page, 2), state({}, [{ page, hours: 50 }]))).toStrictEqual([page]);
    expect(counted(threeOf(page, 80))).toStrictEqual([]);
    const noDate = threeOf(page).map((found) => ({ ...found, at: 'no date' }));
    expect(counted(noDate)).toStrictEqual([]);
  });

  it('[PPG-08] 20 waiting fixes give no page, and 19 give pages (valid, invalid)', () => {
    const fixes = (count: number): Map<string, Hold> =>
      new Map(numbered(count).map((page) => [`x/${page}`, holdOf('fix', 1)] as const));
    expect(listOf(['tasks/a.md'], { holds: fixes(20) }).take).toStrictEqual([]);
    expect(listOf(['tasks/a.md'], { holds: fixes(20) }).waitingFixes).toHaveLength(20);
    expect(listOf(['tasks/a.md'], { holds: fixes(19) }).take).toHaveLength(1);
  });

  it('[PPG-09] a page in the set of the files has process true, and one that is not has false (valid)', () => {
    const list = listOf(['tasks/run-a-sweep.md', 'work-order.md'], {
      existing: ['tasks/run-a-sweep.md'],
    });
    expect(list.take.map(({ page, process }) => [page, process])).toStrictEqual([
      ['tasks/run-a-sweep.md', true],
      ['work-order.md', false],
    ]);
    expect(list.gone).toStrictEqual([]);
  });

  it('[PPG-10] a page has at most 5 samples, each of another issue, newest first, each text at most 200 characters (valid)', () => {
    const page = 'tasks/a.md';
    const entries = [
      ...[6, 5, 4, 3, 2, 1].map((issue) => entry(page, issue, 7 - issue, 'x'.repeat(300))),
      entry(page, 6, 0.5, 'newest'),
    ];
    const [found] = candidatesOf({ ...state(), entries });
    expect(found?.issues).toBe(6);
    expect(found?.entries).toBe(7);
    expect(found?.kinds).toStrictEqual({ guess: 7, search: 0, stop: 0 });
    expect(found?.samples.map((sample) => sample.issue)).toStrictEqual([6, 5, 4, 3, 2]);
    expect(found?.samples.every((sample) => sample.missing.length <= 200)).toBe(true);
    expect(found?.samples[0]).toStrictEqual({
      kind: 'guess',
      missing: 'newest',
      issue: 6,
      comment: entries.at(-1)?.comment,
      at: ago(0.5),
    });
  });

  it('[PPG-11] a page with no file that changed on main is gone, and the next page takes its place (invalid)', () => {
    const pages = numbered(11);
    const [first = ''] = pages;
    const list = listOf(pages, { existing: pages.slice(1), changed: [first] });
    expect(list.gone).toStrictEqual([first]);
    expect(list.take.map((found) => found.page)).toStrictEqual(pages.slice(1));
    expect(list.rest).toBe(0);
  });

  it('[PPG-12] an entry that is older than the last change of its page does not count, also when both are of one day (invalid)', () => {
    const page = 'tasks/a.md';
    expect(counted(threeOf(page, 5), state({}, [{ page, hours: 2 }]))).toStrictEqual([]);
    expect(counted(threeOf(page, 30), state({}, [{ page, hours: 26 }]))).toStrictEqual([]);
    expect(counted(threeOf(page, 5), state({}, [{ page, hours: 26 }]))).toStrictEqual([page]);
  });

  it('[PPG-13] the newest line of a page wins, in each order of the markers (valid)', () => {
    const marker = (word: string, hours: number) =>
      comment(`POLISH until=${ago(hours)}\n${word} tasks/a.md: x`, {
        createdAt: ago(hours),
        updatedAt: ago(0),
      });
    const markers = [marker('fix', 48), marker('watch', 2)];
    for (const list of [markers, markers.toReversed()]) {
      const read = [{ page: 'tasks/a.md', at: ago(90) }];
      const holds = heldOf(list, read, 'ai-sdlc');
      expect([...holds]).toStrictEqual([['tasks/a.md', holdOf('watch', 2)]]);
      const change = [{ page: 'tasks/a.md', hours: 24 }];
      expect(counted(threeOf('tasks/a.md'), state({ holds }, change))).toStrictEqual([]);
    }
  });

  it('[PPG-14] only a fix that still stands waits: a fix that is on main, a fix of 15 days and the other words do not count, and the oldest is first (valid, invalid)', () => {
    const standing = numbered(19).map((page, at) => [page, holdOf('fix', 19 - at)] as const);
    const others = [
      ['x/on-main.md', holdOf('fix', 48)],
      ['x/old.md', holdOf('fix', 15 * 24)],
      ['x/watch.md', holdOf('watch', 1)],
      ['x/ask.md', holdOf('ask', 1)],
      ['x/read.md', holdOf('read', 1)],
    ] as const;
    const list = pagesOf({
      ...state({ holds: new Map([...standing.toReversed(), ...others]) }, [
        { page: 'x/on-main.md', hours: 24 },
      ]),
      candidates: [candidate('tasks/a.md')],
      existing: new Set(['tasks/a.md']),
      changed: new Set(),
    });
    expect(list.waitingFixes).toStrictEqual(numbered(19));
    expect(list.take).toHaveLength(1);
  });

  it('[PPG-15] a marker that is quoted, indented or not at the start, and a line that is indented or in a list, hold nothing (invalid)', () => {
    const line = 'fix tasks/a.md: done';
    const bodies = [
      `> POLISH until=x\n${line}`,
      ` POLISH until=x\n${line}`,
      `I saw this:\nPOLISH until=x\n${line}`,
      `POLISHED until=x\n${line}`,
      `POLISH until=x\n  ${line}\n- ${line}\n> ${line}`,
    ];
    for (const body of bodies) expect(heldOf([comment(body)], [], 'ai-sdlc').size).toBe(0);
    expect(heldOf([comment(`POLISH until=x\n${line}`)], [], 'ai-sdlc').size).toBe(1);
  });

  it('[PPG-16] [regression] an edit 50 hours ago invalidates entries from 60 hours ago (invalid)', () => {
    const page = 'tasks/a.md';
    const entries = threeOf(page, 60);
    expect(counted(entries)).toStrictEqual([page]);
    expect(counted(entries, state({}, [{ page, hours: 50 }]))).toStrictEqual([]);
  });
});
