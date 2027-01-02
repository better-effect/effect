import type { ChangeFeedPort } from '@better-effect/zf-ports';
import { ok } from '@better-effect/kernel';
import { inWindow, earlierOrders } from '../src/selection.ts';
import { learningWindowOf as windowOf } from '@better-effect/zf-process-rules';
import { describe, it, expect } from '@rstest/core';
import type { TrackerComment } from '@better-effect/zf-model';
import { isoOf } from '@better-effect/zf-model';
import { jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, sampleIssue, fakeGit } from '@better-effect/zf-testkit';
import { coverage, evidenceOf } from '../src/history.ts';
import { reviewLearningJob } from '../src/job.ts';
const before = isoOf(SAMPLE_TIME - 60000);
function note(id: number, body: string): TrackerComment {
  return {
    id,
    createdAt: before,
    updatedAt: before,
    trusted: true,
    author: 'octo',
    body,
    url: `https://github.com/${SAMPLE_REPOSITORY}/pull/3#issuecomment-${String(id)}`,
  };
}
const first = note(1, 'Follow-up filed: #17 and #18.\nAlso see #20.');
describe('review history', () => {
  it('distinguishes comma lists and multiple named filings from source citations', () => {
    const rows = evidenceOf(
      [
        note(7, 'Follow-up filed: #30, #31, #32.'),
        note(8, 'Follow-up filed: #33 (first) and #34 (from PR #22)'),
        note(9, 'Follow-up filed: #35. Earlier work in #18.'),
      ],
      SAMPLE_REPOSITORY,
    );
    expect(rows.map((r) => r.targets)).toEqual([[30, 31, 32], [33, 34], [35]]);
  });
  it('includes source and target context before the first window is recorded', () => {
    const target = {
      ...note(3, 'Clarification'),
      url: `https://github.com/${SAMPLE_REPOSITORY}/issues/18#issuecomment-3`,
    };
    const rows = [target, first, note(2, 'VERDICT: APPROVED')];
    const initial = evidenceOf(rows, SAMPLE_REPOSITORY);
    expect(initial.map((r) => r.kind)).toEqual(['filing', 'context', 'context']);
    expect(evidenceOf(rows, SAMPLE_REPOSITORY, new Set([3, 17, 18]))).toEqual(initial);
  });
  it('counts unique links with provenance, rejecting quotes, untrusted sources and cross-repository URLs', () => {
    const rows = evidenceOf(
      [
        first,
        first,
        note(2, 'Follow-up filed: #17'),
        note(3, '> Follow-up filed: #19'),
        { ...note(4, 'Follow-up filed: #19'), trusted: false },
        {
          ...note(5, 'Follow-up filed: #19'),
          url: 'https://github.com/else/repo/issues/9#issuecomment-5',
        },
      ],
      SAMPLE_REPOSITORY,
    );
    expect(rows.map((r) => r.targets)).toEqual([[17, 18], [17]]);
    expect(coverage(rows)).toBe(
      '2 filing comments, 2 distinct targets, 1 source threads, 0 finding records',
    );
  });
  it('replaces a stale copy after an edit and retains its source URL', () => {
    const corrected = { ...first, updatedAt: isoOf(SAMPLE_TIME), body: 'Follow-up filed: #30' };
    expect(evidenceOf([corrected, first], SAMPLE_REPOSITORY)).toMatchObject([
      { url: first.url, targets: [30] },
    ]);
  });
});
function rig() {
  const kit = jobPortsKit({
    job: 'review-learning',
    options: { since: isoOf(SAMPLE_TIME - 120000), tracking: 5, prompts: ['author.md'] },
    issues: [sampleIssue({ number: 5 })],
    comments: { 3: [first, note(2, 'VERDICT: APPROVED')] },
  });
  const { ports, pass, tracker } = kit;
  const prepare = async (body: string) => {
    const git = fakeGit({
      files: { [`${ports.state().baseRef}:${ports.setup.config.processFolder}/author.md`]: body },
    });
    return reviewLearningJob.prepare({ ...ports, git }, pass)({});
  };
  return { tracker, prepare };
}
describe('review learning', () => {
  it('preserves interrupted windows, advances on durable reports and wakes on prompt changes', async () => {
    const { prepare, tracker } = rig();
    const plan = await prepare('old');
    expect(plan).toMatchObject({ kind: 'ok', value: { kind: 'ask-model' } });
    expect(await prepare('old')).toEqual(plan);
    const window = tracker.commentsOf(5)[0]?.body.split('\n')[0] ?? '';
    expect(window).toMatch(/^LEARNING WINDOW /u);
    const key = window.split(' ').at(-1);
    await tracker.postComment(5, `LEARNING REPORT ${String(key)}\nExcluded: missing evidence.`)({});
    expect(await prepare('old')).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
    expect(await prepare('old')).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
    expect(await prepare('new')).toMatchObject({ kind: 'ok', value: { kind: 'ask-model' } });
  });
});

describe('durable coverage', () => {
  const start = isoOf(SAMPLE_TIME - 120000);
  const until = isoOf(SAMPLE_TIME - 90000);
  const revision = 'a'.repeat(64);
  const key = 'b'.repeat(64);
  const header = `LEARNING WINDOW ${revision} ${start} ${until} ${key}`;
  const begin = note(20, `${header}\nThreads 3 17 18`);
  const report = note(
    21,
    `LEARNING REPORT ${key}\nEvidence: compared the source against the original order`,
  );
  const end = note(22, `${header.replace('WINDOW', 'COVERAGE')} report=21`);
  it('needs ordered trusted evidence on the exact window before moving past it', () => {
    for (const bad of [
      { ...report, trusted: false },
      { ...report, id: 19 },
      { ...report, id: 23 },
      { ...report, body: report.body.replace(key, revision) },
      note(21, `LEARNING REPORT ${key}\nunfinished`),
    ]) {
      expect(windowOf([begin, bad, end], revision, start, SAMPLE_TIME).since).toBe(start);
    }
    const done = windowOf([end, report, begin], revision, start, SAMPLE_TIME);
    expect(done.since).toBe(until);
    expect([...done.threads]).toEqual([3, 17, 18]);
    const prior = { ...begin, body: `${begin.body}\nDiscoveries 3=15 4=10 3=20` };
    expect([...windowOf([end, report, prior], revision, start, SAMPLE_TIME).earliest]).toEqual([
      [3, 15],
      [4, 10],
    ]);
  });
  it('preserves pending thread identities when the filing disappears', () => {
    const replacement = note(21, header.replace(key, 'c'.repeat(64)));
    const result = windowOf([begin, replacement], revision, start, SAMPLE_TIME);
    expect([...result.threads]).toEqual([3, 17, 18]);
    const context = evidenceOf(
      [note(8, 'Withdrawn'), note(9, 'CLAIM stage=plan')],
      SAMPLE_REPOSITORY,
      result.threads,
    );
    expect(context.map((c) => c.kind)).toEqual(['context']);
    expect(coverage(context)).toContain('0 finding records');
  });
  it('binds replacement coverage to the new report after deletion', () => {
    const replacement = { ...report, id: 23 };
    const earlier = [begin, end, replacement];
    expect(windowOf(earlier, revision, start, SAMPLE_TIME).since).toBe(start);
    const corrected = note(24, end.body.replace('report=21', 'report=23'));
    expect(windowOf([...earlier, corrected], revision, start, SAMPLE_TIME).since).toBe(until);
  });
  it('accepts a matching report across alternating host inventories', () => {
    const other = note(21, header.replace(key, 'c'.repeat(64)));
    const noteA = { ...report, id: 22 };
    const coveredA = note(23, end.body.replace('report=21', 'report=22'));
    expect(windowOf([begin, other, noteA, coveredA], revision, start, SAMPLE_TIME).since).toBe(
      until,
    );
  });
  it('cannot jump over a missing window even if a later report is complete', () => {
    const other = header.replace(until, before).replace(start, until);
    expect(
      windowOf(
        [note(20, other), report, note(22, `${other.replace('WINDOW', 'COVERAGE')} report=21`)],
        revision,
        start,
        SAMPLE_TIME,
      ).since,
    ).toBe(start);
  });
  it('revisits corrections on covered threads without treating fenced examples as new findings', () => {
    const example = note(33, 'VERDICT: APPROVED\n~~~\nFINDING #3/F1 example\n~~~');
    expect(evidenceOf([example], SAMPLE_REPOSITORY)).toEqual([]);
    const correction = note(34, 'Superseded by new evidence');
    expect(evidenceOf([correction], SAMPLE_REPOSITORY, new Set([3]))).toMatchObject([
      { id: 34, source: 3 },
    ]);
  });
});

describe('selecting historical evidence', () => {
  it('includes the start second and keeps edits at the end for the next window', () => {
    const window = {
      since: before,
      until: isoOf(SAMPLE_TIME),
      threads: new Set<number>(),
      pending: false,
    };
    const edited = { ...first, updatedAt: window.until };
    expect(inWindow([first], SAMPLE_REPOSITORY, window, 5)).toHaveLength(1);
    expect(inWindow([edited, first], SAMPLE_REPOSITORY, window, 5)).toEqual([]);
  });
  it('does not disclose later rounds or a different issue in the collection', () => {
    const order = {
      started: Date.parse(before) - 1,
      stage: 'plan',
      issue: 3,
      pull: undefined,
      model: 'fixture',
      vendor: 'fixture',
      runId: 'fixture',
      revision: 'a'.repeat(40),
      fingerprint: undefined,
    };
    expect(
      earlierOrders(
        [order, { ...order, started: SAMPLE_TIME }, { ...order, issue: 98 }],
        evidenceOf([first], SAMPLE_REPOSITORY),
      ),
    ).toEqual([order]);
  });
});

describe('target-only changes', () => {
  it('revisits a closed target with no new comments once and then sleeps', async () => {
    const kit = jobPortsKit({
      job: 'review-learning',
      options: { since: isoOf(SAMPLE_TIME - 120000), tracking: 5, prompts: ['author.md'] },
      issues: [sampleIssue({ number: 5 })],
      comments: { 3: [first] },
    });
    const { ports, pass, tracker } = kit;
    let closed = false;
    let changedAt = before;
    const git = fakeGit({
      files: { [`${ports.state().baseRef}:${ports.setup.config.processFolder}/author.md`]: 'old' },
    });
    const changes: ChangeFeedPort = {
      itemsSince: () => async () => Promise.resolve(ok({ rows: [], whole: true })),
      newestEvents: () => async () => Promise.resolve(ok({ ids: [], edges: [] })),
      threadStates: (numbers) => async () =>
        Promise.resolve(
          ok(
            numbers.map((number) => ({
              number,
              kind: number === 17 ? ('Issue' as const) : ('PullRequest' as const),
              state: closed && number === 17 ? ('CLOSED' as const) : ('OPEN' as const),
              updatedAt: changedAt,
            })),
          ),
        ),
    };
    const prepare = async (seconds: number) =>
      reviewLearningJob.prepare(
        { ...ports, git, tracker: { ...ports.tracker, changes } },
        { ...pass, startedAt: pass.startedAt + seconds * 1000 },
      )({});
    const report = async () => {
      const header =
        tracker
          .commentsOf(5)
          .filter((c) => c.body.startsWith('LEARNING WINDOW '))
          .at(-1)
          ?.body.split('\n')[0] ?? '';
      await tracker.postComment(
        5,
        `LEARNING REPORT ${String(header.split(' ').at(-1))}\nEvidence: reviewed historical targets`,
      )({});
    };
    const seed = await prepare(0);
    expect(JSON.stringify(seed)).toContain('1 confirmed issue targets, 1 pull references');
    await report();
    expect(await prepare(0)).toMatchObject({ value: { kind: 'done' } });
    changedAt = isoOf(SAMPLE_TIME);
    expect(await prepare(1)).toMatchObject({ value: { kind: 'done' } });
    closed = true;
    await kit.clock.advance(2000);
    const review = await prepare(2);
    expect(review).toMatchObject({
      value: {
        kind: 'ask-model',
        inputs: [
          {
            value: {
              targets: [
                { number: 17, state: 'CLOSED', previous: 'OPEN', origins: [{ url: first.url }] },
              ],
            },
          },
        ],
      },
    });
    closed = false;
    expect(await prepare(2)).toEqual(review);
    await report();
    expect(await prepare(2)).toMatchObject({ value: { kind: 'done' } });
    await kit.clock.advance(1000);
    expect(await prepare(3)).toMatchObject({ value: { kind: 'ask-model' } });
    await report();
    expect(await prepare(3)).toMatchObject({ value: { kind: 'done' } });
    expect(await prepare(4)).toMatchObject({ value: { kind: 'done' } });
  });
});
