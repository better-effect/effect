import { fakeClock, op, run } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { collectInputs } from '../src/inputs-collect.ts';
import {
  linkedIssuesText,
  linkedRefsOf,
  LINKED_CONCURRENCY,
  LINKED_LIMIT,
} from '../src/linked-issues.ts';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleSnapshot,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { comment, MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';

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

describe('linked-issues: unit tests generated from this BDD description: Given an item that names other issues in its blockers, its body and its comments, When the linked issues are read, Then the numbers come in the order blockers, the issues of the newest verdict, body, newest comment, never the item or its PR, at most twenty, each issue gives its title, state, stage label and newest marker line, a failed read is recorded for that issue only, an item that names none gives no file, and a marker of a comment of an untrusted author feeds neither the newest marker of a linked issue nor the links of the newest verdict (ADLI-15)', () => {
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
      questionQueue: 730,
    });
    const git = fakeGit({ head: 'a'.repeat(40), remote: {} });
    const named = valueOf(await run(collectInputs(tracker, git, input('needs #30'))));
    const none = valueOf(await run(collectInputs(tracker, git, input('nothing'))));
    expect(named.map((file) => file.name).includes('linked-issues.json')).toBe(true);
    expect(none.map((file) => file.name).includes('linked-issues.json')).toBe(false);
    const linked = named.find((file) => file.name === 'linked-issues.json');
    expect(linked?.path).toBe('inputs/linked-issues.json');
  });

  it('[ADLI-10] the issues that the newest verdict names are listed with the follow-up that an earlier comment filed, as in the case of #379', () => {
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: 379, body: 'Blocked by #743 and #2729, see #2649 and #245.' }),
      pull: undefined,
      blockers: [
        { number: 377, open: false, labels: [] },
        { number: 1039, open: false, labels: [] },
      ],
      issueComments: [
        comment(1, 'VERDICT: APPROVED\nROUND: 1\nsee #1970', 1),
        comment(2, 'Follow-up filed: #3502', 2),
        comment(
          3,
          'VERDICT: CHANGES_REQUESTED\nROUND: 2\n[follow-up #3502] base refresh, also #3449 and #3465',
          3,
        ),
        comment(4, 'RELEASED stage=plan-review worker=a lease-until=none reason=handoff', 4),
      ],
    });
    expect(linkedRefsOf(snapshot, MARKER_TEXTS)).toStrictEqual([
      { number: 377, source: 'blocker' },
      { number: 1039, source: 'blocker' },
      { number: 3502, source: 'comment' },
      { number: 3449, source: 'comment' },
      { number: 3465, source: 'comment' },
      { number: 743, source: 'body' },
      { number: 2729, source: 'body' },
      { number: 2649, source: 'body' },
      { number: 245, source: 'body' },
      { number: 1970, source: 'comment' },
    ]);
  });

  it('[ADLI-11] a body that names thirty issues does not cut the issues of the newest verdict', () => {
    const body = Array.from({ length: 30 }, (_, at) => `#${String(100 + at)}`).join(' ');
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: OWN, body }),
      pull: undefined,
      issueComments: [comment(1, 'VERDICT: CHANGES_REQUESTED\nROUND: 1\n[follow-up #3502]', 1)],
    });
    const refs = linkedRefsOf(snapshot, MARKER_TEXTS);
    expect(refs).toHaveLength(LINKED_LIMIT);
    expect(refs[0]).toStrictEqual({ number: 3502, source: 'comment' });
  });

  it('[ADLI-12] a verdict that names no issue changes nothing, and a verdict that names only the item adds no row', () => {
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: OWN, body: 'see #30' }),
      pull: undefined,
      issueComments: [comment(1, `VERDICT: APPROVED\nROUND: 1\nabout #${String(OWN)}`, 1)],
    });
    expect(linkedRefsOf(snapshot, MARKER_TEXTS)).toStrictEqual([{ number: 30, source: 'body' }]);
  });

  it('[ADLI-13] a linked-issues file read through the tracker holds the issue of the newest verdict with its state', async () => {
    const tracker = trackerWith([sampleIssue({ number: 3502, title: 'follow-up', labels: [] })]);
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: OWN, body: 'nothing here' }),
      pull: undefined,
      issueComments: [comment(1, 'VERDICT: CHANGES_REQUESTED\nROUND: 2\n[follow-up #3502]', 1)],
    });
    const rows = rowsOf(valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot))));
    expect(
      rows.map((row) => [field(row, 'number'), field(row, 'title'), field(row, 'source')]),
    ).toStrictEqual([[3502, 'follow-up', 'comment']]);
  });

  it('[ADLI-15] the newest marker of a linked issue and the verdict that feeds the links come from trusted authors only (invalid)', async () => {
    const stranger = (id: number, body: string, minutes: number) => ({
      ...comment(id, body, minutes),
      author: 'stranger',
      trusted: false,
    });
    const tracker = trackerWith([sampleIssue({ number: 30, title: 'other', labels: [] })], {
      30: [comment(1, 'PLAN READY round=1 planner=a', 1), stranger(2, 'SETTLED by DL-1: x', 2)],
    });
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: OWN, body: 'needs #30' }),
      pull: undefined,
      issueComments: [stranger(5, 'VERDICT: CHANGES_REQUESTED\nROUND: 2\n[follow-up #9999]', 5)],
    });
    const rows = rowsOf(valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot))));
    const markers = rows
      .filter((row) => field(row, 'number') === 30)
      .map((row) => [field(row, 'number'), row['lastMarker']]);
    expect(markers).toStrictEqual([
      [
        30,
        {
          key: 'plan-ready',
          firstLine: 'PLAN READY round=1 planner=a',
          createdAt: '2026-12-18T08:01:00.000Z',
          url: 'https://example.test/c/1',
        },
      ],
    ]);
    expect(linkedRefsOf(snapshot, MARKER_TEXTS).map((ref) => ref.number)).toStrictEqual([30, 9999]);
  });

  it('[ADLI-14] a title of 400 characters is cut at 300 characters with the cut line (exceptional)', async () => {
    const tracker = trackerWith([sampleIssue({ number: 31, title: 'T'.repeat(400), labels: [] })]);
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: OWN, body: 'see #31' }),
      pull: undefined,
    });
    const rows = rowsOf(valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot))));
    expect(rows.map((row) => field(row, 'title'))).toStrictEqual([
      `${'T'.repeat(300)}\n[cut: 100 more characters]`,
    ]);
  });

  it('[ADLI-16] the issues are read side by side, at most four at once, and the rows stay in the order of the references (valid)', async () => {
    const numbers = Array.from({ length: 10 }, (_, at) => 40 + at);
    const tracker = trackerWith(
      numbers.map((number) => sampleIssue({ number, title: `issue ${String(number)}` })),
    );
    const live = { now: 0, peak: 0 };
    const slow = {
      ...tracker,
      issue: (number: number) =>
        op<{ errors: TrackerError }>('slow-issue')(async (ctx) => {
          live.now += 1;
          live.peak = Math.max(live.peak, live.now);
          await ctx.sleep(5);
          live.now -= 1;
          return ctx.use(tracker.issue(number));
        }),
    };
    const body = numbers.map((number) => `#${String(number)}`).join(' ');
    const snapshot = sampleSnapshot({ issue: sampleIssue({ number: OWN, body }) });
    const rows = rowsOf(valueOf(await run(linkedIssuesText(slow, MARKER_TEXTS, snapshot))));
    expect(rows.map((row) => field(row, 'number'))).toStrictEqual(numbers);
    expect(live.peak).toBeGreaterThan(1);
    expect(live.peak).toBeLessThanOrEqual(LINKED_CONCURRENCY);
  });

  it('[ADLI-17] one issue that fails among parallel reads is recorded alone and the rest are kept (exceptional)', async () => {
    const tracker = trackerWith([
      sampleIssue({ number: 41, title: 'a' }),
      sampleIssue({ number: 43, title: 'c' }),
    ]);
    const snapshot = sampleSnapshot({ issue: sampleIssue({ number: OWN, body: '#41 #42 #43' }) });
    const rows = rowsOf(valueOf(await run(linkedIssuesText(tracker, MARKER_TEXTS, snapshot))));
    expect(
      rows.map((row) => [field(row, 'number'), field(row, 'error') === undefined]),
    ).toStrictEqual([
      [41, true],
      [42, false],
      [43, true],
    ]);
  });
});
