import { describe, expect, it } from '@rstest/core';
import type { MergeGroupRun } from '@better-effect/zf-ports';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { isoOf } from '@better-effect/zf-model';
import { CAUSE_WINDOW_MS, countedRunsOf, sharedCausesOf } from '../src/cause-count.ts';
import type { SharedCause } from '../src/cause-count.ts';
import type { NotedKey } from '../src/failed-run.ts';
import type { RunNote } from '../src/run-notes.ts';
import { HOUR, groupRun, sha } from './support/main-care-rig.ts';

const key = (name: string): NotedKey => ({
  key: `test a:test ${name}`,
  kind: 'test',
  task: 'a:test',
  id: name,
});

interface Seeded {
  readonly run: MergeGroupRun;
  readonly keys?: readonly string[];
}

const seeded = (
  id: number,
  pull: number,
  keys: readonly string[] | null = ['AB-1'],
  over: Partial<MergeGroupRun> = {},
): Seeded => ({ run: groupRun(id, pull, over), ...(keys === null ? {} : { keys }) });

const noted = (id: number, pull: number): Seeded => ({ run: groupRun(id, pull) });

interface Marks {
  readonly known?: Readonly<Record<string, number>>;
  readonly repaired?: Readonly<Record<string, number>>;
}

function causes(all: readonly Seeded[], marks: Marks = {}): readonly SharedCause[] {
  const notes = new Map<number, RunNote>(
    all.flatMap(({ run, keys }) =>
      keys === undefined ? [] : [[run.id, { id: run.id, keys: keys.map(key), outside: true }]],
    ),
  );
  const counted = countedRunsOf({ runs: all.map(({ run }) => run), notes, now: SAMPLE_TIME });
  const asMap = (from: Readonly<Record<string, number>> = {}) =>
    new Map(Object.entries(from).map(([name, at]) => [key(name).key, at]));
  return sharedCausesOf({ counted, known: asMap(marks.known), repaired: asMap(marks.repaired) });
}

const on = (parent: number): Partial<MergeGroupRun> => ({ baseSha: sha(parent) });
const three = [seeded(1, 11), seeded(2, 12), seeded(3, 13)];
const pullsOf = (found: readonly SharedCause[]) => found.map(({ pulls }) => pulls);

describe('the count of shared causes: unit tests generated from this BDD description: Given the failed runs of the merge groups with their notes, When the job counts, Then a cause needs three pull requests in 24 hours and a run behind a failed parent with the same key does not count', () => {
  it('[QFC-01] three pull requests give a cause and two give none (valid and invalid)', () => {
    expect(pullsOf(causes(three))).toStrictEqual([[11, 12, 13]]);
    expect(causes(three.slice(1))).toStrictEqual([]);
  });

  it('[QFC-02] three runs of one pull request give none (invalid)', () => {
    expect(causes([seeded(1, 11), seeded(2, 11), seeded(3, 11)])).toStrictEqual([]);
  });

  it('[QFC-03] a group behind a group with the same key does not count, also over two parents (invalid)', () => {
    const chain = [seeded(1, 11), seeded(2, 12, ['AB-1'], on(1)), seeded(3, 13, ['AB-1'], on(2))];
    expect(causes(chain)).toStrictEqual([]);
    const over = [seeded(4, 14, ['CD-2'], on(1)), seeded(5, 15, ['AB-1'], on(4))];
    expect(causes([...over, seeded(1, 11), seeded(6, 16)])).toStrictEqual([]);
  });

  it('[QFC-04] a group behind a group that failed on another key counts (valid)', () => {
    const behind = [seeded(4, 14, ['CD-2']), seeded(2, 12, ['AB-1'], on(4))];
    expect(pullsOf(causes([...behind, seeded(1, 11), seeded(3, 13)]))).toStrictEqual([
      [11, 12, 13],
    ]);
  });

  it('[QFC-05] a parent that passed ends the walk (valid)', () => {
    const passed = seeded(4, 14, null, { state: 'passed', ...on(1) });
    const found = causes([seeded(1, 11), seeded(2, 12, ['AB-1'], on(4)), seeded(3, 13), passed]);
    expect(pullsOf(found)).toStrictEqual([[11, 12, 13]]);
  });

  it('[QFC-06] a parent that still runs, or that has no note, holds the run back (exceptional)', () => {
    const running = seeded(4, 14, null, { state: 'running' });
    const behindRunning = seeded(2, 12, ['AB-1'], on(4));
    expect(causes([seeded(1, 11), behindRunning, seeded(3, 13), running])).toStrictEqual([]);
    const behindUnread = seeded(2, 12, ['AB-1'], on(5));
    expect(causes([seeded(1, 11), behindUnread, seeded(3, 13), noted(5, 15)])).toStrictEqual([]);
  });

  it('[QFC-07] a run at exactly 24 hours counts and one a millisecond older does not (valid and invalid)', () => {
    const at = (age: number) => ({ startedAt: isoOf(SAMPLE_TIME - age) });
    const edge = seeded(3, 13, ['AB-1'], at(CAUSE_WINDOW_MS));
    expect(causes([seeded(1, 11), seeded(2, 12), edge])).toHaveLength(1);
    const old = seeded(3, 13, ['AB-1'], at(CAUSE_WINDOW_MS + 1));
    expect(causes([seeded(1, 11), seeded(2, 12), old])).toStrictEqual([]);
  });

  it('[QFC-08] 60 keys that share their runs give one cause with the others in its list (valid)', () => {
    const many = Array.from({ length: 60 }, (_, at) => `AB-${String(at + 10)}`);
    const found = causes([seeded(1, 11, many), seeded(2, 12, many), seeded(3, 13, many)]);
    expect(found).toHaveLength(1);
    expect(found[0]?.main.id).toBe('AB-10');
    expect(found[0]?.keys).toHaveLength(60);
  });

  it('[QFC-09] a run with a known cause does not count for a second one (invalid)', () => {
    const both = [1, 2, 3].map((id) => seeded(id, id + 10, ['AB-1', 'CD-2']));
    const found = causes(both, { known: { 'CD-2': 7 } });
    expect(found.map(({ issue }) => issue)).toStrictEqual([7]);
  });

  it('[QFC-10] runs before the repair do not count and three runs after it do (valid)', () => {
    const repair = SAMPLE_TIME - 2 * HOUR;
    expect(causes(three, { repaired: { 'AB-1': SAMPLE_TIME - HOUR } })).toStrictEqual([]);
    expect(pullsOf(causes(three, { repaired: { 'AB-1': repair } }))).toStrictEqual([[11, 12, 13]]);
  });

  it('[QFC-11] a cause that closed with no merged pull request gives none inside the window (invalid)', () => {
    expect(causes(three, { repaired: { 'AB-1': Number.POSITIVE_INFINITY } })).toStrictEqual([]);
  });

  it('[QFC-12] two groups that name each other as parent end the walk (exceptional)', () => {
    const loop = [seeded(1, 11, ['AB-1'], on(2)), seeded(2, 12, ['AB-1'], on(1))];
    expect(causes([...loop, seeded(3, 13), seeded(4, 14), seeded(5, 15)])).toHaveLength(1);
  });

  it('[QFC-13] five stacked groups that broke on one change give no cause (invalid)', () => {
    const stack = [1, 2, 3, 4, 5].map((id) =>
      seeded(id, 5179 + id, ['AB-1'], id === 1 ? {} : on(id - 1)),
    );
    expect(causes(stack)).toStrictEqual([]);
  });
});
