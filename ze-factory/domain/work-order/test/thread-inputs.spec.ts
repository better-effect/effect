import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ReviewThread, WorkState } from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import { collectInputs } from '../src/inputs-collect.ts';
import type { InputFile } from '../src/inputs.ts';
import { HISTORY_WHAT, THREADS_WHAT } from '../src/thread-inputs.ts';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  samplePull,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import {
  itemOf,
  markersFor,
  MARKER_TEXTS,
  pullOf,
  valueOf,
} from '@better-effect/zf-process-rules/testkit';

const THREAD: ReviewThread = {
  id: 'PRRT_open',
  isResolved: false,
  path: 'src/a.ts',
  first: { author: 'bot', body: 'rename it', createdAt: '2026-12-18T10:00:00Z' },
  recent: [
    { author: 'bot', body: 'rename it', createdAt: '2026-12-18T10:00:00Z' },
    { author: 'octo', body: 'done in abc', createdAt: '2026-12-18T10:05:00Z' },
  ],
};
const EDITS = [
  { editedAt: '2026-12-01T10:00:00Z', text: 'first body' },
  { editedAt: '2026-12-02T10:00:00Z', text: 'second body' },
];

function trackerOf(): TrackerPort {
  return fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 })],
      pulls: [samplePull(41)],
      reviewThreads: { 41: [THREAD] },
      bodyEdits: { 12: EDITS },
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
}

async function filesOf(
  state: WorkState,
  options: { readonly pull?: boolean; readonly tracker?: TrackerPort } = {},
): Promise<readonly InputFile[]> {
  const snapshot = itemOf({
    labels: [`stage:${state}`],
    ...(options.pull === false ? {} : { pull: pullOf() }),
  });
  return valueOf(
    await run(
      collectInputs(options.tracker ?? trackerOf(), fakeGit(), {
        state,
        snapshot,
        queue: undefined,
        markers: markersFor(snapshot),
        rows: [],
        markerTexts: MARKER_TEXTS,
        mainClone: '/main',
        branch: 'issue-12',
        questionQueue: 730,
      }),
    ),
  );
}

function named(list: readonly InputFile[], name: string): InputFile | undefined {
  return list.find((item) => item.name === name);
}

function failing(method: 'reviewThreads' | 'bodyHistory'): TrackerPort {
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 })],
      pulls: [samplePull(41)],
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  tracker.failNext(method, 'outage');
  tracker.failNext(method, 'outage');
  return tracker;
}

describe('thread and body history inputs: unit tests generated from this BDD description: Given an item with a PR that holds review threads and an issue whose body was edited, When the input files of a work order are made for each state, Then pr-threads.json is written in red, green, code review and merge when the item has a PR, body-history.json is written in plan, plan review, red review and code review, no other state gets them, and a failed read puts its error into the file and the run goes on', () => {
  it('[WOTH-01] pr-threads.json holds the PR number and each thread with its node id, state, path, first comment and recent comments (valid)', async () => {
    const file = named(await filesOf('code-review'), 'pr-threads.json');
    expect(file?.path).toBe('inputs/pr-threads.json');
    expect(JSON.parse(file?.text ?? 'null')).toStrictEqual({
      pull: 41,
      totalCount: 1,
      truncated: false,
      threads: [THREAD],
      error: null,
    });
  });

  it('[WOTH-02] pr-threads.json is written in red, green, code review and merge, and in no other state (valid)', async () => {
    const states: readonly WorkState[] = [
      'plan',
      'plan-review',
      'red',
      'red-review',
      'green',
      'code-review',
      'merge',
      'decide',
    ];
    const written: WorkState[] = [];
    for (const state of states) {
      if (named(await filesOf(state), 'pr-threads.json') !== undefined) written.push(state);
    }
    expect(written).toStrictEqual(['red', 'green', 'code-review', 'merge']);
  });

  it('[WOBH-01] body-history.json holds the issue number and the edits of the body, oldest first (valid)', async () => {
    const file = named(await filesOf('plan'), 'body-history.json');
    expect(file?.path).toBe('inputs/body-history.json');
    expect(JSON.parse(file?.text ?? 'null')).toStrictEqual({
      issue: 12,
      totalCount: 2,
      truncated: false,
      edits: EDITS,
      error: null,
    });
  });

  it('[WOBH-02] body-history.json is written in plan, plan review, red review and code review, and in no other state (valid)', async () => {
    const states: readonly WorkState[] = [
      'plan',
      'plan-review',
      'red',
      'red-review',
      'green',
      'code-review',
      'merge',
      'decide',
    ];
    const written: WorkState[] = [];
    for (const state of states) {
      if (named(await filesOf(state), 'body-history.json') !== undefined) written.push(state);
    }
    expect(written).toStrictEqual(['plan', 'plan-review', 'red-review', 'code-review']);
  });

  it('[WOBH-03] an issue body with no edit gives an empty list of edits (valid)', async () => {
    const tracker = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 12 })],
        pulls: [samplePull(41)],
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const file = named(await filesOf('plan', { tracker }), 'body-history.json');
    expect(JSON.parse(file?.text ?? 'null')).toStrictEqual({
      issue: 12,
      totalCount: 0,
      truncated: false,
      edits: [],
      error: null,
    });
  });

  it('[WOTH-03] an item with no PR gets no pr-threads.json in any state, and still gets body-history.json (invalid)', async () => {
    for (const state of ['red', 'green', 'code-review', 'merge'] as const) {
      expect(named(await filesOf(state, { pull: false }), 'pr-threads.json')).toBeUndefined();
    }
    expect(named(await filesOf('code-review', { pull: false }), 'body-history.json')).toBeDefined();
  });

  it('[WOTH-04] a failed read of the threads puts null and the error into the file and the run goes on (exceptional)', async () => {
    const list = await filesOf('green', { tracker: failing('reviewThreads') });
    expect(JSON.parse(named(list, 'pr-threads.json')?.text ?? 'null')).toStrictEqual({
      pull: 41,
      threads: null,
      error: 'outage: fake reviewThreads failed: outage',
    });
    expect(named(list, 'pr.json')).toBeDefined();
  });

  it('[WOBH-04] a failed read of the body history puts null and the error into the file and the run goes on (exceptional)', async () => {
    const list = await filesOf('plan', { tracker: failing('bodyHistory') });
    expect(JSON.parse(named(list, 'body-history.json')?.text ?? 'null')).toStrictEqual({
      issue: 12,
      edits: null,
      error: 'outage: fake bodyHistory failed: outage',
    });
    expect(named(list, 'issue.md')).toBeDefined();
  });

  it('[WOTH-05] the two files say what they hold, including totalCount, truncated and the error field (valid)', async () => {
    const list = await filesOf('code-review');
    expect(named(list, 'pr-threads.json')?.what).toBe(THREADS_WHAT);
    expect(named(list, 'body-history.json')?.what).toBe(HISTORY_WHAT);
    for (const what of [THREADS_WHAT, HISTORY_WHAT]) {
      expect(what).toContain('`totalCount`');
      expect(what).toContain('`truncated`');
      expect(what).toContain('`error`');
    }
  });

  it('[WOBH-05] a history that GitHub holds more edits of than the read returned says truncated with the total (exceptional)', async () => {
    const tracker = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 12 })],
        pulls: [samplePull(41)],
        bodyEdits: { 12: EDITS },
        bodyTotals: { 12: 100 },
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const file = named(await filesOf('plan', { tracker }), 'body-history.json');
    expect(JSON.parse(file?.text ?? 'null')).toMatchObject({
      totalCount: 100,
      truncated: true,
      edits: EDITS,
    });
  });
});
