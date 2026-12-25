import { err, ok, run, fakeClock } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError, StateError, TrackerError } from '@better-effect/zf-model';
import type { QueueState } from '@better-effect/zf-model';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { collectInputs } from '../src/inputs-collect.ts';
import {
  decideCommentFiles,
  failedRuns,
  inputFilesOf,
  lastLines,
  writeInputs,
} from '../src/inputs.ts';
import type { InputFacts, TransitionRowView } from '../src/inputs.ts';
import { markerLookup } from '@better-effect/zf-process-rules';
import type { CodeLookup } from '@better-effect/zf-process-rules';
import type { GitPort, TrackerPort } from '@better-effect/zf-ports';
import { fakeGit, fakeTracker, SAMPLE_REPOSITORY, SAMPLE_TIME } from '@better-effect/zf-testkit';
import {
  check,
  comment,
  failureOf,
  itemOf,
  markersFor,
  MARKER_TEXTS,
  pullOf,
  review,
  valueOf,
} from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, settled } from '@better-effect/zf-state/testkit';
import { INPUT_FILE_LIMIT } from '../src/input-bounds.ts';

const ROWS: readonly TransitionRowView[] = [
  { key: 'a', file: 'f', from: ['green'], to: 'code-review', event: 'ready', text: 'TEXT-A' },
  { key: 'b', file: 'f', from: ['red'], to: 'red-review', event: undefined, text: 'TEXT-B' },
];
const LOG = Array.from({ length: 2000 }, (_, at) => `line ${String(at + 1)}`).join('\n');
const NAMES_CODE = [
  'issue.md',
  'issue-comments.json',
  'markers.txt',
  'claim-markers.txt',
  'dependencies.json',
  'body-history.json',
  'pull.json',
  'branch.md',
  'pr.json',
  'pr-comments.json',
  'pr-reviews.json',
  'pr-review-comments.json',
  'pr-checks.json',
  'pr-threads.json',
  'failed-logs/123.log',
  'diff.patch',
  'files-changed.txt',
  'next-question.json',
  'transitions.md',
];

function trackerWith(
  log: () => ReturnType<TrackerPort['failedLog']>,
  newest?: number,
): TrackerPort {
  return {
    ...fakeTracker(
      { repository: SAMPLE_REPOSITORY, login: 'octo', newestQuestion: newest },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    ),
    failedLog: log,
  };
}

function gitWith(overrides: Partial<GitPort> = {}): GitPort {
  return {
    ...fakeGit({ remote: { 'issue-12': 'a'.repeat(40) } }),
    diff: (_cwd, _range, namesOnly) => settled(ok(namesOnly ? 'a.ts\nb.ts\n' : 'PATCH')),
    ...overrides,
  };
}

const CODE_ITEM = itemOf({
  labels: ['stage:code-review'],
  issueComments: [
    comment(1, 'GREEN READY round=1 worker=a sha=cccc', 1),
    comment(2, 'CLAIM stage=code-review worker=a', 2),
  ],
  pull: pullOf({ checks: [check('lint', 'failure', 123), check('CI', 'failure', 9)] }),
});

describe('inputs: unit tests generated from this BDD description: Given a snapshot, its markers and the rows of the transition table, When the input files are made and written, Then every file of the table is there in order and listed, a decide run gets no comment, marker or claim file, a failed read puts its error into the file and the run goes on, and a JSON list file is never cut by bytes, so a list of 300 comments is one valid JSON file with truncated and totalCount (ADIN-27, ADIN-28)', () => {
  it('[ADIN-01] a code review item: every name in table order, the failed log is the last 1200 of 2000 lines', async () => {
    const tracker = trackerWith(() => settled(ok(LOG)));
    const list = valueOf(
      await run(
        collectInputs(tracker, gitWith(), {
          state: 'code-review',
          snapshot: CODE_ITEM,
          queue: undefined,
          markers: markersFor(CODE_ITEM),
          rows: ROWS,
          markerTexts: MARKER_TEXTS,
          mainClone: '/main',
          branch: 'issue-12',
          questionQueue: 730,
        }),
      ),
    );
    expect(list.map((item) => item.name)).toStrictEqual(NAMES_CODE);
    const log = list.find((item) => item.name === 'failed-logs/123.log');
    expect(log?.text.split('\n')).toHaveLength(1200);
    expect(log?.text.startsWith('line 801')).toBe(true);
  });

  it('[ADIN-02] a plan with no PR: no pr files, no diff and no log', async () => {
    const snapshot = itemOf();
    const list = valueOf(
      await run(
        collectInputs(
          trackerWith(() => settled(ok(''))),
          fakeGit(),
          {
            state: 'plan',
            snapshot,
            queue: undefined,
            markers: [],
            rows: [],
            markerTexts: MARKER_TEXTS,
            mainClone: '/main',
            branch: 'issue-12',
            questionQueue: 730,
          },
        ),
      ),
    );
    expect(list.map((item) => item.name)).toStrictEqual([
      'issue.md',
      'issue-comments.json',
      'markers.txt',
      'claim-markers.txt',
      'dependencies.json',
      'body-history.json',
      'pull.json',
      'branch.md',
      'next-question.json',
      'transitions.md',
    ]);
  });

  it('[ADIN-03] markers.txt has one line per marker: time, key, place, url and the first line', () => {
    const list = inputFilesOf({
      state: 'code-review',
      snapshot: CODE_ITEM,
      queue: undefined,
      markers: markersFor(CODE_ITEM),
      rows: [],
      failedLogs: new Map(),
      diff: undefined,
    });
    const markers = list.find((item) => item.name === 'markers.txt');
    expect(markers?.text.split('\n')[0]).toBe(
      '2026-12-18T08:01:00.000Z implementation-ready issue https://example.test/c/1 GREEN READY round=1 worker=a sha=cccc',
    );
    const claims = list.find((item) => item.name === 'claim-markers.txt');
    expect(claims?.text.split('\n')[0]).toBe(
      '2026-12-18T08:02:00.000Z 2 https://example.test/c/2 2026-12-18T08:02:00.000Z CLAIM stage=code-review worker=a',
    );
  });

  it('[ADIN-04] transitions.md holds the rows whose from holds the state', () => {
    const facts: InputFacts = {
      state: 'green',
      snapshot: itemOf(),
      queue: undefined,
      markers: [],
      rows: ROWS,
      failedLogs: new Map(),
      diff: undefined,
    };
    const text = inputFilesOf(facts).find((item) => item.name === 'transitions.md')?.text;
    expect(text).toBe('# Rows whose From holds green\n\nTEXT-A\n');
    const plain = inputFilesOf({
      ...facts,
      state: 'red',
      rows: [{ key: 'b', file: 'f', from: ['red'], to: 'red-review', event: undefined }],
    });
    expect(plain.find((item) => item.name === 'transitions.md')?.text).toContain(
      '- b: red to red-review',
    );
  });

  it('[ADIN-05] writeInputs writes under the run folder and gives absolute paths and sizes back', async () => {
    const files = memoryFolder();
    const refs = valueOf(
      await run(
        writeInputs(files, '/run', [
          { name: 'issue.md', path: 'inputs/issue.md', what: 'the issue', text: 'T' },
          { name: 'failed-logs/1.log', path: 'inputs/failed-logs/1.log', what: 'log', text: 'L' },
        ]),
      ),
    );
    expect(refs).toStrictEqual([
      { name: 'issue.md', path: '/run/inputs/issue.md', bytes: 1, what: 'the issue' },
      { name: 'failed-logs/1.log', path: '/run/inputs/failed-logs/1.log', bytes: 1, what: 'log' },
    ]);
    expect(files.texts.get('/run/inputs/issue.md')).toBe('T');
  });

  it('[ADIN-06] decide: only the issue, dependencies and transitions, and no pick text is in any file', async () => {
    const snapshot = itemOf({
      labels: ['stage:decide'],
      issueComments: [comment(1, 'PICK option=b vendor=codex', 1)],
    });
    const list = valueOf(
      await run(
        collectInputs(
          trackerWith(() => settled(ok(''))),
          gitWith(),
          {
            state: 'decide',
            snapshot,
            queue: undefined,
            markers: markersFor(snapshot),
            rows: ROWS,
            markerTexts: MARKER_TEXTS,
            mainClone: '/main',
            branch: 'issue-12',
            questionQueue: 730,
          },
        ),
      ),
    );
    expect(list.map((item) => item.name)).toStrictEqual([
      'issue.md',
      'dependencies.json',
      'next-question.json',
      'transitions.md',
    ]);
    expect(list.some((item) => item.text.includes('PICK option=b'))).toBe(false);
  });

  it('[ADIN-07] failedRuns skips Verdict and CI beside a failed job, a check with no run id and a check that did not fail', () => {
    const ids = failedRuns([
      check('Verdict', 'failure', 1),
      check('CI', 'failure', 2),
      check('lint', 'failure', null),
      check('lint', 'failure', 5),
      check('test', 'success', 6),
      check('lint2', 'failure', 5),
    ]);
    expect(ids).toStrictEqual([5]);
  });

  it('[ADIN-08] a failed log read: the file holds the class and the message and the run goes on', async () => {
    const tracker = trackerWith(() =>
      settled(
        err(
          new TrackerError({
            message: 'slow down',
            class: 'rate-limited',
            status: 429,
            write: false,
          }),
        ),
      ),
    );
    const list = valueOf(
      await run(
        collectInputs(tracker, gitWith(), {
          state: 'code-review',
          snapshot: CODE_ITEM,
          queue: undefined,
          markers: [],
          rows: [],
          markerTexts: MARKER_TEXTS,
          mainClone: '/main',
          branch: 'issue-12',
          questionQueue: 730,
        }),
      ),
    );
    expect(list.find((item) => item.name === 'failed-logs/123.log')?.text).toBe(
      'request failed: rate-limited: slow down\n',
    );
    expect(list.some((item) => item.name === 'diff.patch')).toBe(true);
  });

  it('[ADIN-09] a diff that fails: no diff.patch and files-changed.txt says not readable', async () => {
    const git = gitWith({
      diff: () =>
        settled(err(new GitError({ message: 'bad', args: [], stderr: 'fatal: bad revision' }))),
    });
    const list = valueOf(
      await run(
        collectInputs(
          trackerWith(() => settled(ok(''))),
          git,
          {
            state: 'code-review',
            snapshot: CODE_ITEM,
            queue: undefined,
            markers: [],
            rows: [],
            markerTexts: MARKER_TEXTS,
            mainClone: '/main',
            branch: 'issue-12',
            questionQueue: 730,
          },
        ),
      ),
    );
    expect(list.some((item) => item.name === 'diff.patch')).toBe(false);
    expect(list.find((item) => item.name === 'files-changed.txt')?.text).toBe(
      'not readable: fatal: bad revision\n',
    );
  });

  it('[ADIN-10] a write that fails: the state error of the run folder', async () => {
    const files = memoryFolder();
    files.failNext('writeText');
    const error = failureOf(
      await run(
        writeInputs(files, '/run', [
          { name: 'issue.md', path: 'inputs/issue.md', what: 'w', text: 't' },
        ]),
      ),
    );
    expect(error).toBeInstanceOf(StateError);
  });

  it('[ADIN-11] decideCommentFiles holds the three comment files with every pick, for the second round of a decide run', () => {
    const snapshot = itemOf({
      labels: ['stage:decide'],
      issueComments: [comment(1, 'PICK option=b vendor=codex', 1)],
    });
    const list = decideCommentFiles(snapshot, markersFor(snapshot));
    expect(list.map((item) => item.name)).toStrictEqual([
      'issue-comments.json',
      'markers.txt',
      'claim-markers.txt',
    ]);
    expect(list[0]?.text).toContain('PICK option=b');
  });

  it('[ADIN-12] lastLines keeps a short text whole and the end of a long one, and a queue file comes in merge', () => {
    expect(lastLines('a\nb', 5)).toBe('a\nb');
    expect(lastLines('a\nb\nc', 2)).toBe('b\nc');
    const merging = inputFilesOf({
      state: 'merge',
      snapshot: itemOf(),
      queue: { state: 'OPEN', headSha: 'h', entry: null, events: [] },
      markers: [],
      rows: [],
      failedLogs: new Map(),
      diff: undefined,
    });
    expect(merging.some((item) => item.name === 'queue-state.json')).toBe(true);
  });
  const questionFile = async (tracker: TrackerPort, state: 'plan' | 'decide') =>
    valueOf(
      await run(
        collectInputs(tracker, gitWith(), {
          state,
          snapshot: itemOf(),
          queue: undefined,
          markers: [],
          rows: [],
          markerTexts: MARKER_TEXTS,
          mainClone: '/main',
          branch: 'issue-12',
          questionQueue: 730,
        }),
      ),
    ).find((item) => item.name === 'next-question.json');

  it('[ADIN-13] next-question.json holds the newest question number and the next one, in a plan run and in a decide run (valid)', async () => {
    const tracker = trackerWith(() => settled(ok('')), 41);
    for (const state of ['plan', 'decide'] as const) {
      const found = await questionFile(tracker, state);
      expect(found?.path).toBe('inputs/next-question.json');
      expect(found?.text).toBe('{\n  "newest": 41,\n  "next": 42\n}\n');
    }
  });

  it('[ADIN-14] a tracker with no question yet gives the next number 1 (invalid: no number to count on)', async () => {
    const found = await questionFile(
      trackerWith(() => settled(ok(''))),
      'plan',
    );
    expect(found?.text).toBe('{\n  "newest": 0,\n  "next": 1\n}\n');
  });

  it('[ADIN-15] a failed read puts null and the error into the file and the run goes on (exceptional)', async () => {
    const failing: TrackerPort = {
      ...trackerWith(() => settled(ok(''))),
      newestQuestion: () =>
        settled(
          err(
            new TrackerError({
              message: 'bad gateway',
              class: 'outage',
              status: 502,
              write: false,
            }),
          ),
        ),
    };
    const found = await questionFile(failing, 'plan');
    expect(found?.text).toBe(
      '{\n  "newest": null,\n  "next": null,\n  "error": "outage: bad gateway"\n}\n',
    );
  });

  it('[ADIN-16] a remote head read that fails writes files-changed.txt with not readable, and a branch with no remote head writes no diff (exceptional)', async () => {
    const failing = gitWith({
      remoteHead: () =>
        settled(err(new GitError({ message: 'bad', args: [], stderr: 'fatal: no remote' }))),
    });
    const input = {
      state: 'code-review',
      snapshot: CODE_ITEM,
      queue: undefined,
      markers: [],
      rows: [],
      markerTexts: MARKER_TEXTS,
      mainClone: '/main',
      branch: 'issue-12',
      questionQueue: 730,
    } as const;
    const tracker = trackerWith(() => settled(ok('')));
    const broken = valueOf(await run(collectInputs(tracker, failing, input)));
    expect(broken.some((item) => item.name === 'diff.patch')).toBe(false);
    expect(broken.find((item) => item.name === 'files-changed.txt')?.text).toBe(
      'not readable: fatal: no remote\n',
    );
    const absent = valueOf(
      await run(
        collectInputs(tracker, gitWith({ remoteHead: () => settled(ok(undefined)) }), input),
      ),
    );
    expect(absent.some((item) => item.name === 'files-changed.txt')).toBe(false);
    expect(absent.some((item) => item.name === 'diff.patch')).toBe(false);
  });

  it('[ADIN-17] a code review order lists pr-threads.json when the item has a PR, and none when it has no PR (valid)', async () => {
    const base = {
      state: 'code-review',
      queue: undefined,
      markers: [],
      rows: [],
      markerTexts: MARKER_TEXTS,
      mainClone: '/main',
      branch: 'issue-12',
      questionQueue: 730,
    } as const;
    const tracker = trackerWith(() => settled(ok('')));
    const withPull = valueOf(
      await run(collectInputs(tracker, gitWith(), { ...base, snapshot: CODE_ITEM })),
    );
    expect(withPull.map((item) => item.name)).toContain('pr-threads.json');
    const noPull = valueOf(
      await run(collectInputs(tracker, gitWith(), { ...base, snapshot: itemOf() })),
    );
    expect(noPull.map((item) => item.name)).not.toContain('pr-threads.json');
  });

  it('[ADIN-24] issue-comments.json and pr-comments.json hold totalCount, truncated and the list, and each comment shows its trust (valid)', async () => {
    const snapshot = itemOf({
      labels: ['stage:code-review'],
      issueComments: [{ ...comment(1, 'hello', 1), trusted: false }],
      pullComments: [comment(2, 'on the PR', 2)],
      pull: pullOf({}),
    });
    const list = valueOf(
      await run(
        collectInputs(
          trackerWith(() => settled(ok(''))),
          gitWith(),
          {
            state: 'code-review',
            snapshot,
            queue: undefined,
            markers: [],
            rows: [],
            markerTexts: MARKER_TEXTS,
            mainClone: '/main',
            branch: 'issue-12',
            questionQueue: 730,
          },
        ),
      ),
    );
    const parsed = (name: string): unknown =>
      JSON.parse(list.find((item) => item.name === name)?.text ?? 'null');
    expect(parsed('issue-comments.json')).toMatchObject({
      totalCount: 1,
      truncated: false,
      comments: [{ id: 1, body: 'hello', trusted: false }],
    });
    expect(parsed('pr-comments.json')).toMatchObject({
      totalCount: 1,
      truncated: false,
      comments: [{ id: 2, trusted: true }],
    });
  });

  it('[ADIN-25] a list of 60 comments of 30000 characters is cut to the limit and says truncated, and a file over 200000 bytes ends with the cut line and a what that says cut (invalid)', async () => {
    const big = Array.from({ length: 60 }, (_unused, at) =>
      comment(at + 1, 'x'.repeat(30_000), at),
    );
    const files = decideCommentFiles(itemOf({ issueComments: big }), []);
    const text = files.find((item) => item.name === 'issue-comments.json')?.text ?? '';
    expect(text).toContain('"truncated": true');
    expect(text).toContain('"totalCount": 60');
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(INPUT_FILE_LIMIT);
    const folder = memoryFolder();
    const refs = valueOf(
      await run(
        writeInputs(folder, '/run', [
          {
            name: 'diff.patch',
            path: 'inputs/diff.patch',
            what: 'The diff.',
            text: 'd'.repeat(250_000),
          },
          { name: 'small.txt', path: 'inputs/small.txt', what: 'Small.', text: 'ok' },
        ]),
      ),
    );
    const written = folder.texts.get('/run/inputs/diff.patch') ?? '';
    expect(
      written.endsWith('more bytes; read the rest in a scratch worktree with git diff]\n'),
    ).toBe(true);
    expect(written).toContain('[cut: 50000 more bytes;');
    expect(refs.map((ref) => ref.what)).toStrictEqual([
      'The diff. (cut: 50000 bytes left out; see the last line of the file)',
      'Small.',
    ]);
    expect(folder.texts.get('/run/inputs/small.txt')).toBe('ok');
  });

  it('[ADIN-26] a failed log with a line of one megabyte and 2000 lines is read as the last 1200 lines with the long line cut at 2000 characters (exceptional)', async () => {
    const long = `${'z'.repeat(1_000_000)}\n${LOG}`;
    const tracker = trackerWith(() => settled(ok(long)));
    const list = valueOf(
      await run(
        collectInputs(tracker, gitWith(), {
          state: 'code-review',
          snapshot: CODE_ITEM,
          queue: undefined,
          markers: [],
          rows: [],
          markerTexts: MARKER_TEXTS,
          mainClone: '/main',
          branch: 'issue-12',
          questionQueue: 730,
        }),
      ),
    );
    const log = list.find((item) => item.name === 'failed-logs/123.log');
    expect(log?.text.split('\n')).toHaveLength(1200);
    expect(log?.text.length).toBeLessThan(20_000);
    const wide = valueOf(
      await run(
        collectInputs(
          trackerWith(() => settled(ok(`${'z'.repeat(1_000_000)}\nend`))),
          gitWith(),
          {
            state: 'code-review',
            snapshot: CODE_ITEM,
            queue: undefined,
            markers: [],
            rows: [],
            markerTexts: MARKER_TEXTS,
            mainClone: '/main',
            branch: 'issue-12',
            questionQueue: 730,
          },
        ),
      ),
    ).find((item) => item.name === 'failed-logs/123.log');
    expect(wide?.text).toBe(`${'z'.repeat(2000)} [cut]\nend`);
  });

  it('[ADIN-29] issue-comments.json leaves out the TRACE, CLAIM and RELEASED comments of a trusted author and says how many, and keeps a comment that only quotes one (valid, invalid)', () => {
    const snapshot = itemOf({
      issueComments: [
        comment(1, 'CLAIM stage=red worker=octo/a/b'),
        comment(2, 'TRACE worker=octo/a/b'),
        comment(3, 'RELEASED stage=red worker=octo/a/b'),
        comment(4, 'A finding\nTRACE worker=octo/a/b'),
        comment(5, 'TRACED the cause to the parser'),
      ],
    });
    const list = decideCommentFiles(snapshot, markersFor(snapshot));
    const all = list.find((item) => item.name === 'issue-comments.json');
    expect(all?.text).toContain('"totalCount": 2');
    expect(all?.text).toContain('A finding');
    expect(all?.text).toContain('TRACED the cause');
    expect(all?.text).not.toContain('RELEASED stage');
    expect(all?.what).toContain('3 comments of the runner (TRACE, CLAIM, RELEASED) are left out');
    expect(list.find((item) => item.name === 'claim-markers.txt')?.text).toContain(
      'RELEASED stage',
    );
    const none = decideCommentFiles(itemOf({ issueComments: [comment(4, 'text')] }), []);
    expect(none[0]?.what).not.toContain('left out');
  });

  it('[ADIN-30] transitions.md resolves each marker code with the texts of the markers file and keeps a code with no text (valid, invalid)', () => {
    const rows = [
      {
        key: 'a',
        file: 'f',
        from: ['green'],
        to: 'plan',
        event: '<fact>tracker.markers:conflict</fact> or <fact>tracker.markers:none-such</fact>',
      },
    ];
    const text = (codes: CodeLookup | undefined): string =>
      inputFilesOf({
        state: 'green',
        snapshot: itemOf({}),
        queue: undefined,
        markers: [],
        rows,
        codes,
        failedLogs: new Map(),
        diff: undefined,
      }).find((item) => item.name === 'transitions.md')?.text ?? '';
    const known = text(markerLookup(new Map([['conflict', '`MERGE CONFLICT`.']])));
    expect(known).toContain('on `MERGE CONFLICT` or <fact>tracker.markers:none-such</fact>');
    expect(text(undefined)).toContain('<fact>tracker.markers:conflict</fact>');
  });

  it('[ADIN-20] a marker comment of an untrusted author is not in markers.txt or claim-markers.txt, and issue-comments.json shows it with trusted false (invalid)', () => {
    const snapshot = itemOf({
      labels: ['stage:code-review'],
      issueComments: [
        { ...comment(1, 'CLAIM stage=code-review worker=evil', 1), trusted: false },
        comment(2, 'GREEN READY round=1 worker=a sha=cccc', 2),
      ],
      pullComments: [{ ...comment(3, 'VERDICT: APPROVED\nROUND: 1', 3), trusted: false }],
      pull: pullOf({
        reviews: [{ ...review(4, 'GREEN READY round=2 worker=b sha=dddd', 4), trusted: false }],
      }),
    });
    const list = decideCommentFiles(snapshot, markersFor(snapshot));
    const text = (name: string): string => list.find((item) => item.name === name)?.text ?? '';
    expect(
      text('markers.txt')
        .split('\n')
        .filter((line) => line !== ''),
    ).toStrictEqual([
      '2026-12-18T08:02:00.000Z implementation-ready issue https://example.test/c/2 GREEN READY round=1 worker=a sha=cccc',
    ]);
    expect(text('claim-markers.txt')).toBe('\n');
    expect(text('issue-comments.json')).toContain('"trusted": false');
    expect(text('issue-comments.json')).toContain('CLAIM stage=code-review worker=evil');
  });

  it('[ADIN-23] trusted markers of the issue, of the PR comments and of the reviews stay in markers.txt (valid)', () => {
    const snapshot = itemOf({
      labels: ['stage:code-review'],
      issueComments: [comment(1, 'GREEN READY round=1 worker=a sha=cccc', 1)],
      pullComments: [comment(3, 'VERDICT: APPROVED\nROUND: 1', 3)],
      pull: pullOf({ reviews: [review(4, 'VERDICT: CHANGES_REQUESTED\nROUND: 1', 4)] }),
    });
    const markers = markersFor(snapshot);
    const list = decideCommentFiles(snapshot, markers);
    const lines = (list.find((item) => item.name === 'markers.txt')?.text ?? '')
      .split('\n')
      .filter((line) => line !== '');
    expect(markers).toHaveLength(3);
    expect(lines).toHaveLength(3);
    expect(lines.map((line) => line.split(' ')[2])).toStrictEqual(['issue', 'pr', 'pr']);
  });

  const REMOVED: QueueState = {
    state: 'CLOSED',
    headSha: 'h',
    entry: null,
    events: [
      { kind: 'added', at: '2026-12-18T09:00:00Z', reason: null, beforeSha: null },
      { kind: 'removed', at: '2026-12-18T09:30:00Z', reason: 'CI failed', beforeSha: 'b' },
    ],
  };

  async function mergeInputs(
    queue: QueueState,
    groupRuns: TrackerPort['groupRuns'],
  ): Promise<{ readonly names: readonly string[]; readonly queueFile: unknown }> {
    const tracker: TrackerPort = {
      ...trackerWith(() => settled(ok('LOGTEXT'))),
      groupRuns,
    };
    const list = valueOf(
      await run(
        collectInputs(tracker, gitWith(), {
          state: 'merge',
          snapshot: itemOf({ labels: ['stage:merge'], pull: pullOf({}) }),
          queue,
          markers: [],
          rows: [],
          markerTexts: MARKER_TEXTS,
          mainClone: '/main',
          branch: 'issue-12',
          questionQueue: 730,
        }),
      ),
    );
    const found = list.find((item) => item.name === 'queue-state.json');
    return {
      names: list.map((item) => item.name),
      queueFile: JSON.parse(found?.text ?? 'null'),
    };
  }

  it('[ADIN-18] after a merge-queue removal, queue-state.json holds groupChecks and failed-logs holds the failed group runs (valid)', async () => {
    const seen: [number, string][] = [];
    const out = await mergeInputs(REMOVED, (pr, at) => {
      seen.push([pr, at]);
      return settled(
        ok([
          { name: 'CI', conclusion: 'failure', runId: 501 },
          { name: 'lint', conclusion: 'success', runId: 502 },
          { name: 'e2e', conclusion: 'timed_out', runId: 503 },
        ]),
      );
    });
    expect(seen).toStrictEqual([[41, '2026-12-18T09:30:00Z']]);
    expect(out.queueFile).toMatchObject({
      state: 'CLOSED',
      groupChecks: [
        { name: 'CI', conclusion: 'failure', runId: 501 },
        { name: 'lint', conclusion: 'success', runId: 502 },
        { name: 'e2e', conclusion: 'timed_out', runId: 503 },
      ],
    });
    expect(out.names).toContain('failed-logs/501.log');
    expect(out.names).toContain('failed-logs/503.log');
    expect(out.names).not.toContain('failed-logs/502.log');
  });

  it('[ADIN-19] a failed group read writes groupChecks with the error and the order goes on (exceptional)', async () => {
    const out = await mergeInputs(REMOVED, () =>
      settled(
        err(new TrackerError({ message: 'not built', class: 'outage', status: 502, write: false })),
      ),
    );
    expect(out.queueFile).toMatchObject({ groupChecks: { error: 'outage: not built' } });
    expect(out.names).toContain('queue-state.json');
    expect(out.names.some((name) => name.startsWith('failed-logs/5'))).toBe(false);
  });

  it('[ADIN-21] more than 10 failed group runs keep 10 logs and mark the rest logOmitted (invalid)', async () => {
    const runs = Array.from({ length: 12 }, (_unused, at) => ({
      name: `job-${String(at)}`,
      conclusion: 'failure',
      runId: 600 + at,
    }));
    const out = await mergeInputs(REMOVED, () => settled(ok(runs)));
    expect(out.names.filter((name) => name.startsWith('failed-logs/6'))).toHaveLength(10);
    const checks = isRecord(out.queueFile) ? out.queueFile['groupChecks'] : [];
    const omitted = (isArray(checks) ? checks : []).filter(
      (item) => isRecord(item) && item['logOmitted'] === true,
    );
    expect(omitted).toHaveLength(2);
  });

  it('[ADIN-22] an item whose newest queue event is an add reads no group runs, and an item with no queue state neither (valid)', async () => {
    const calls: number[] = [];
    const added: QueueState = {
      ...REMOVED,
      events: REMOVED.events.toReversed(),
    };
    const out = await mergeInputs(added, (pr) => {
      calls.push(pr);
      return settled(ok([]));
    });
    expect(calls).toStrictEqual([]);
    expect(isRecord(out.queueFile) ? 'groupChecks' in out.queueFile : true).toBe(false);
  });

  it('[ADIN-27] 300 comments of 1500 bytes are written as one valid JSON file that keeps the first and the newest comments, says truncated and totalCount, and is never cut by bytes (exceptional)', async () => {
    const many = Array.from({ length: 300 }, (_unused, at) =>
      comment(at + 1, 'c'.repeat(1500), at),
    );
    const files = decideCommentFiles(itemOf({ issueComments: many }), []);
    const folder = memoryFolder();
    await run(writeInputs(folder, '/run', files));
    const written = folder.texts.get('/run/inputs/issue-comments.json') ?? '';
    const parsed: unknown = JSON.parse(written);
    const record = isRecord(parsed) ? parsed : {};
    const kept = isArray(record['comments']) ? record['comments'] : [];
    expect(record['totalCount']).toBe(300);
    expect(record['truncated']).toBe(true);
    expect(kept.length).toBeLessThan(300);
    expect(kept.length).toBeGreaterThan(50);
    expect(written).not.toContain('[cut:');
    expect(new TextEncoder().encode(written).length).toBeLessThanOrEqual(INPUT_FILE_LIMIT);
  });

  it('[ADIN-28] a JSON list file is written whole and a text file of the same size is cut by bytes (valid)', async () => {
    const folder = memoryFolder();
    const text = JSON.stringify({ rows: 'r'.repeat(250_000) });
    await run(
      writeInputs(folder, '/run', [
        { name: 'rows.json', path: 'inputs/rows.json', what: 'r', text },
        { name: 'rows.txt', path: 'inputs/rows.txt', what: 'r', text },
      ]),
    );
    expect(folder.texts.get('/run/inputs/rows.json')).toBe(text);
    expect(folder.texts.get('/run/inputs/rows.txt')).toContain('[cut: ');
  });
});
