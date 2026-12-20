import { fakeClock, run } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { collectInputs } from '../agent-director/src/inputs.ts';
import {
  linkedIssuesText,
  linkedRefsOf,
  LINKED_LIMIT,
} from '../agent-director/src/linked-issues.ts';
import { fakeGit } from './support/agent-director/fake-git.ts';
import { fakeTracker } from './support/agent-director/fake-tracker.ts';
import {
  sampleIssue,
  sampleSnapshot,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
} from './support/agent-director/fixtures.ts';
import { comment, MARKER_TEXTS, valueOf } from './support/agent-director/route-fixtures.ts';

const OWN = 12;

function field(row: Readonly<Record<string, unknown>>, key: string): unknown {
  return row[key];
}

function rowsOf(text: string | undefined): readonly Record<string, unknown>[] {
  const parsed: unknown = JSON.parse(text ?? 'null');
  return isArray(parsed) ? parsed.filter(isRecord) : [];
}

function trackerWith(
  issues: readonly ReturnType<typeof sampleIssue>[],
  comments: Parameters<typeof fakeTracker>[0]['comments'] = {},
) {
  return fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', issues, comments },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
}

describe('linked-issues: unit tests generated from this BDD description: Given an item that names other issues in its blockers, its body and its comments, When the linked issues are read, Then the numbers come in the order blockers, body, newest comment, never the item or its PR, at most twenty, each issue gives its title, state, stage label and newest marker line, a failed read is recorded for that issue only, and an item that names none gives no file', () => {
  it('[ADLI-01] blockers first, then the body in reading order, then the comments newest first, with no repeat, no item and no PR', () => {
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: OWN, body: 'See #30 and #31, again #30 and #12.' }),
      pull: undefined,
      blockers: [{ number: 40, open: true, labels: [] }],
      issueComments: [
        comment(1, 'old remark about #50', 1),
        comment(2, 'new remark about #51 and #31', 2),
      ],
    });
    expect(linkedRefsOf(snapshot)).toStrictEqual([
      { number: 40, source: 'blocker' },
      { number: 30, source: 'body' },
      { number: 31, source: 'body' },
      { number: 51, source: 'comment' },
      { number: 50, source: 'comment' },
    ]);
  });

  it('[ADLI-02] a number inside a word, a path, an entity or a heading hash is no reference', () => {
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: OWN, body: 'C#1 a/b#2 &#39; ## 3 x##4 #5x ok #6' }),
    });
    expect(linkedRefsOf(snapshot)).toStrictEqual([{ number: 6, source: 'body' }]);
  });

  it('[ADLI-03] at most twenty issues, the blockers kept first', () => {
    const body = Array.from({ length: 30 }, (_, at) => `#${String(100 + at)}`).join(' ');
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: OWN, body }),
      blockers: [{ number: 9, open: false, labels: [] }],
    });
    const refs = linkedRefsOf(snapshot);
    expect(refs).toHaveLength(LINKED_LIMIT);
    expect(refs[0]).toStrictEqual({ number: 9, source: 'blocker' });
    expect(refs.at(-1)).toStrictEqual({ number: 118, source: 'body' });
  });

  it('[ADLI-04] a read gives title, state, stage label and the newest marker line, and skips a claim marker', async () => {
    const tracker = trackerWith(
      [
        sampleIssue({
          number: 30,
          title: 'the other thing',
          state: 'closed',
          labels: ['stage:plan-review', 'scope:x'],
        }),
      ],
      {
        30: [
          comment(1, 'PLAN READY round=1 planner=a', 1),
          comment(2, 'CLAIM stage=plan-review worker=a', 2),
        ],
      },
    );
    const snapshot = sampleSnapshot({ issue: sampleIssue({ number: OWN, body: 'needs #30' }) });
    const text = valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot)));
    expect(rowsOf(text)).toStrictEqual([
      {
        number: 30,
        source: 'body',
        title: 'the other thing',
        state: 'closed',
        stateLabel: 'stage:plan-review',
        lastMarker: {
          key: 'plan-ready',
          firstLine: 'PLAN READY round=1 planner=a',
          createdAt: '2026-12-18T08:01:00.000Z',
          url: 'https://example.test/c/1',
        },
        lastMarkerError: null,
      },
    ]);
  });

  it('[ADLI-05] an issue with no marker and no stage label gives nulls', async () => {
    const tracker = trackerWith([sampleIssue({ number: 30, labels: ['scope:x'] })], {
      30: [comment(1, 'a remark', 1)],
    });
    const snapshot = sampleSnapshot({ issue: sampleIssue({ number: OWN, body: '#30' }) });
    const rows = rowsOf(valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot))));
    expect(rows.map((row) => [field(row, 'stateLabel'), field(row, 'lastMarker')])).toStrictEqual([
      [null, null],
    ]);
  });

  it('[ADLI-06] an issue that cannot be read is recorded with its error and the next issue is still read', async () => {
    const tracker = trackerWith([sampleIssue({ number: 31, title: 'second' })]);
    const snapshot = sampleSnapshot({ issue: sampleIssue({ number: OWN, body: '#30 #31' }) });
    const rows = rowsOf(valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot))));
    expect(
      rows.map((row) => [
        field(row, 'number'),
        field(row, 'title'),
        field(row, 'error') === undefined,
      ]),
    ).toStrictEqual([
      [30, undefined, false],
      [31, 'second', true],
    ]);
  });

  it('[ADLI-07] a failed read of the comments keeps the issue and records the error in lastMarkerError', async () => {
    const tracker = trackerWith([sampleIssue({ number: 30, title: 'first' })]);
    tracker.before('comments', () => {
      tracker.failNext('comments', 'outage');
    });
    const snapshot = sampleSnapshot({ issue: sampleIssue({ number: OWN, body: '#30' }) });
    const rows = rowsOf(valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot))));
    expect(
      rows.map((row) => [
        field(row, 'title'),
        field(row, 'lastMarker'),
        field(row, 'lastMarkerError') !== null,
      ]),
    ).toStrictEqual([['first', null, true]]);
  });

  it('[ADLI-08] an item that names no issue gives no text and reads nothing', async () => {
    const tracker = trackerWith([]);
    const snapshot = sampleSnapshot({ issue: sampleIssue({ number: OWN, body: 'no refs' }) });
    expect(valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot)))).toBeUndefined();
    expect(tracker.calls).toHaveLength(0);
  });

  it('[ADLI-09] the collected inputs hold linked-issues.json when the item names an issue, and not otherwise', async () => {
    const tracker = trackerWith([sampleIssue({ number: 30, title: 'first' })]);
    const input = (body: string) => ({
      state: 'plan' as const,
      snapshot: sampleSnapshot({ issue: sampleIssue({ number: OWN, body }) }),
      queue: undefined,
      markers: [],
      markerTexts: MARKER_TEXTS,
      rows: [],
      mainClone: '/main',
      branch: 'issue-12',
    });
    const git = fakeGit({ head: 'a'.repeat(40), remote: {} });
    const named = valueOf(await run(collectInputs(tracker, git, input('needs #30'))));
    const none = valueOf(await run(collectInputs(tracker, git, input('nothing'))));
    expect(named.map((file) => file.name).includes('linked-issues.json')).toBe(true);
    expect(none.map((file) => file.name).includes('linked-issues.json')).toBe(false);
    const linked = named.find((file) => file.name === 'linked-issues.json');
    expect(linked?.path).toBe('inputs/linked-issues.json');
  });
});
