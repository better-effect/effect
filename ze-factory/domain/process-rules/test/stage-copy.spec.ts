import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { PullSnapshot } from '@better-effect/zf-model';
import type { StageCopyTracker } from '../src/stage-copy.ts';
import {
  SAMPLE_ISSUE,
  SAMPLE_SHA,
  SAMPLE_TIME,
  fakeLog,
  fakeTracker,
  sampleIssue,
  valueOf,
} from '@better-effect/zf-testkit';
import { closesLineOf } from '@better-effect/tools-pick';
import {
  closedIssueOf,
  copyStageLogged,
  copyStageToPull,
  stageRepairOf,
} from '../src/stage-copy.ts';

const PULL = 50;
const CLOSES = `Closes #${String(SAMPLE_ISSUE)}\n\nBody text.`;

function pullOf(patch: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    number: PULL,
    title: 'pull',
    url: 'https://github.com/octo/repo/pull/50',
    body: CLOSES,
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(SAMPLE_ISSUE)}`,
    headSha: SAMPLE_SHA,
    headRepository: 'octo/repo',
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
    ...patch,
  };
}

function world(options: {
  readonly issueLabels: readonly string[];
  readonly pullLabels: readonly string[];
  readonly pull?: Partial<PullSnapshot>;
}) {
  const tracker = fakeTracker(
    {
      repository: 'octo/repo',
      login: 'octo',
      issues: [sampleIssue({ labels: [...options.issueLabels] })],
      pulls: [pullOf(options.pull)],
      pullLabels: { [PULL]: options.pullLabels },
    },
    fakeClock({ now: SAMPLE_TIME }),
  );
  return { tracker, log: fakeLog() };
}

const INPUT = { issue: SAMPLE_ISSUE, pull: PULL, source: 'swap' } as const;

function names(tracker: ReturnType<typeof world>['tracker']): readonly string[] {
  return tracker.calls.map((call) => call.method);
}

describe('stage copy: unit tests generated from this BDD description: Given the labels of an issue and of its open PR, When the runner computes and writes the copy of the stage label, Then the PR gets the one stage label of the issue, loses each other stage label, keeps every other label, an issue with no stage label leaves the PR with no stage label, and a closed PR, a PR that does not close the issue, an issue with two stage labels and a failed call change nothing and never fail the caller', () => {
  it('[PRSV-01] stageRepairOf of the labels of the issue and the PR adds the stage label of the issue and removes the other stage label only (valid)', () => {
    expect(
      stageRepairOf(['stage:green', 'priority:P1'], ['stage:red', 'scope:tools']),
    ).toStrictEqual({
      kind: 'repair',
      label: 'stage:green',
      add: ['stage:green'],
      remove: ['stage:red'],
    });
  });

  it('[PRSV-02] a PR that holds the stage label of the issue needs no repair (valid)', () => {
    expect(stageRepairOf(['stage:green'], ['stage:green', 'scope:tools'])).toStrictEqual({
      kind: 'none',
      why: 'same',
    });
    expect(stageRepairOf(['priority:P1'], ['scope:tools'])).toStrictEqual({
      kind: 'none',
      why: 'same',
    });
  });

  it('[PRSV-03] an issue with no stage label removes each stage label of the PR, adds none and keeps the other labels (valid)', () => {
    expect(
      stageRepairOf(['priority:P1'], ['stage:red', 'scope:tools', 'stage:plan']),
    ).toStrictEqual({
      kind: 'repair',
      label: undefined,
      add: [],
      remove: ['stage:red', 'stage:plan'],
    });
  });

  it('[PRSV-04] an issue with two stage labels gives no repair (invalid)', () => {
    expect(stageRepairOf(['stage:red', 'stage:green'], ['stage:plan'])).toStrictEqual({
      kind: 'none',
      why: 'many-stages',
    });
  });

  it('[PRSV-05] a PR with the right and a wrong stage label loses only the wrong one (valid)', () => {
    expect(stageRepairOf(['stage:red'], ['stage:red', 'stage:plan', 'wait:owner'])).toStrictEqual({
      kind: 'repair',
      label: 'stage:red',
      add: [],
      remove: ['stage:plan'],
    });
  });

  it('[PRSV-20] closedIssueOf gives the same answers as the pick parser for line 1, CRLF, line 2 and trailing text (valid, invalid)', () => {
    const bodies = ['Closes #5', 'Closes #5\r\nx', 'x\nCloses #5', 'Closes #5 x', 'Fixes #5', ''];
    for (const body of bodies) expect(closedIssueOf(body)).toBe(closesLineOf(body));
    expect(bodies.map(closedIssueOf)).toStrictEqual([
      5,
      5,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('[PRSV-06] closedIssueOf reads Closes #42 on line 1, also with CRLF (valid)', () => {
    expect(closedIssueOf('Closes #42\nmore')).toBe(42);
    expect(closedIssueOf('Closes #42\r\nmore')).toBe(42);
    expect(closedIssueOf('Closes #42')).toBe(42);
  });

  it('[PRSV-07] closedIssueOf reads nothing for Fixes #42, a Closes line that is not line 1, trailing text and an empty body (invalid)', () => {
    expect(closedIssueOf('Fixes #42')).toBeUndefined();
    expect(closedIssueOf('text\nCloses #42')).toBeUndefined();
    expect(closedIssueOf('Closes #42 and more')).toBeUndefined();
    expect(closedIssueOf('')).toBeUndefined();
  });

  it('[PRSV-21] the copy after a swap takes the issue from the shared view, and a rebuild reads the issue itself (valid, invalid)', async () => {
    for (const source of ['swap', 'rebuild'] as const) {
      const { tracker } = world({ issueLabels: ['stage:red'], pullLabels: ['stage:red'] });
      const fresh = sampleIssue({ labels: ['stage:green'] });
      const shared = { ...tracker, issue: () => async () => Promise.resolve(ok(fresh)) };
      await copyStageToPull(Object.assign(tracker, { shared }), { ...INPUT, source })({});
      expect(tracker.pullLabelsOf(PULL)).toStrictEqual(
        source === 'swap' ? ['stage:green'] : ['stage:red'],
      );
    }
  });

  it('[PRSV-08] copyStageToPull on the fake tracker calls issue, pullLabels and labelPull once each, and the PR ends with scope:tools and stage:green (valid)', async () => {
    const { tracker } = world({
      issueLabels: ['stage:green', 'priority:P1'],
      pullLabels: ['stage:red', 'scope:tools'],
    });
    const end = valueOf(await copyStageToPull(tracker, INPUT)({}));
    expect(end).toStrictEqual({
      kind: 'copied',
      label: 'stage:green',
      added: ['stage:green'],
      removed: ['stage:red'],
    });
    expect(names(tracker)).toStrictEqual(['issue', 'pullLabels', 'labelPull']);
    expect(tracker.pullLabelsOf(PULL)).toStrictEqual(['scope:tools', 'stage:green']);
  });

  it('[PRSV-09] a closed PR and a PR whose line 1 closes another issue are kept with not-open and not-closing, with no labelPull (invalid)', async () => {
    const closed = world({
      issueLabels: ['stage:green'],
      pullLabels: [],
      pull: { state: 'closed' },
    });
    expect(valueOf(await copyStageToPull(closed.tracker, INPUT)({}))).toStrictEqual({
      kind: 'kept',
      why: 'not-open',
    });
    expect(names(closed.tracker)).toStrictEqual(['issue', 'pullLabels']);
    const other = world({
      issueLabels: ['stage:green'],
      pullLabels: [],
      pull: { body: 'Closes #1\n' },
    });
    expect(valueOf(await copyStageToPull(other.tracker, INPUT)({}))).toStrictEqual({
      kind: 'kept',
      why: 'not-closing',
    });
    expect(names(other.tracker)).toStrictEqual(['issue', 'pullLabels']);
  });

  it('[PRSV-10] an issue with no stage label removes the stage label of the PR and leaves the other labels (valid)', async () => {
    const { tracker } = world({
      issueLabels: ['priority:P1'],
      pullLabels: ['stage:red', 'scope:tools'],
    });
    expect(valueOf(await copyStageToPull(tracker, INPUT)({}))).toStrictEqual({
      kind: 'copied',
      label: undefined,
      added: [],
      removed: ['stage:red'],
    });
    expect(tracker.pullLabelsOf(PULL)).toStrictEqual(['scope:tools']);
  });

  it('[PRSV-11] a labelPull outage makes copyStageLogged answer undefined and log stage-copy-failed with the class outage, and it does not fail (exceptional)', async () => {
    const { tracker, log } = world({ issueLabels: ['stage:green'], pullLabels: ['stage:red'] });
    tracker.failNext('labelPull', 'outage');
    const end = valueOf(
      await copyStageLogged({ tracker, log }, { ...INPUT, slot: 'plan-1', runId: 'r-1' })({}),
    );
    expect(end).toBeUndefined();
    expect(log.events).toStrictEqual([
      {
        slot: 'plan-1',
        runId: 'r-1',
        event: 'stage-copy-failed',
        detail: {
          issue: SAMPLE_ISSUE,
          pull: PULL,
          source: 'swap',
          class: 'outage',
          message: 'fake labelPull failed: outage',
        },
      },
    ]);
    expect(tracker.pullLabelsOf(PULL)).toStrictEqual(['stage:red']);
  });

  it('[PRSV-12] a failed issue read logs stage-copy-failed and writes no label (exceptional)', async () => {
    const { tracker, log } = world({ issueLabels: ['stage:green'], pullLabels: [] });
    tracker.failNext('issue', 'outage');
    expect(valueOf(await copyStageLogged({ tracker, log }, INPUT)({}))).toBeUndefined();
    expect(names(tracker)).toContain('issue');
    expect(names(tracker)).not.toContain('labelPull');
    expect(log.events.map((event) => event.event)).toStrictEqual(['stage-copy-failed']);
  });

  it('[PRSV-13] copyStageLogged logs stage-copied with the added and removed labels, stage-copy-skipped with the reason, and nothing for a PR that is the same (valid)', async () => {
    const copied = world({ issueLabels: ['stage:green'], pullLabels: ['stage:red'] });
    await copyStageLogged(copied, { ...INPUT, source: 'rebuild' })({});
    expect(copied.log.events).toStrictEqual([
      {
        event: 'stage-copied',
        detail: {
          issue: SAMPLE_ISSUE,
          pull: PULL,
          source: 'rebuild',
          label: 'stage:green',
          added: ['stage:green'],
          removed: ['stage:red'],
        },
      },
    ]);
    await copyStageLogged(copied, INPUT)({});
    expect(copied.log.events).toHaveLength(1);
    const closed = world({
      issueLabels: ['stage:green'],
      pullLabels: [],
      pull: { state: 'closed' },
    });
    await copyStageLogged(closed, INPUT)({});
    expect(closed.log.events).toStrictEqual([
      {
        event: 'stage-copy-skipped',
        detail: { issue: SAMPLE_ISSUE, pull: PULL, source: 'swap', why: 'not-open' },
      },
    ]);
  });

  it('[PRSV-14] for the rebuild source copyStageToPull reads the PR first and the issue last, and for the swap source it reads the issue first (valid)', async () => {
    const rebuild = world({ issueLabels: ['stage:green'], pullLabels: ['stage:red'] });
    await copyStageToPull(rebuild.tracker, { ...INPUT, source: 'rebuild' })({});
    expect(names(rebuild.tracker)).toStrictEqual(['pullLabels', 'issue', 'labelPull']);
    const swap = world({ issueLabels: ['stage:green'], pullLabels: ['stage:red'] });
    await copyStageToPull(swap.tracker, INPUT)({});
    expect(names(swap.tracker)).toStrictEqual(['issue', 'pullLabels', 'labelPull']);
  });

  it('[PRSV-15] a rebuild whose PR is closed reads no issue and a rebuild whose PR read fails reads no issue (exceptional)', async () => {
    const closed = world({
      issueLabels: ['stage:green'],
      pullLabels: [],
      pull: { state: 'closed' },
    });
    expect(
      valueOf(await copyStageToPull(closed.tracker, { ...INPUT, source: 'rebuild' })({})),
    ).toStrictEqual({ kind: 'kept', why: 'not-open' });
    expect(names(closed.tracker)).toStrictEqual(['pullLabels']);
    const failing = world({ issueLabels: ['stage:green'], pullLabels: [] });
    failing.tracker.failNext('pullLabels', 'outage');
    expect(
      valueOf(await copyStageLogged(failing, { ...INPUT, source: 'rebuild' })({})),
    ).toBeUndefined();
    expect(names(failing.tracker)).toStrictEqual(['pullLabels']);
  });

  it('[PRSV-72] for the swap and open-pr sources the issue read and the PR labels read start together, before either ends (valid)', async () => {
    const events: string[] = [];
    const bothStarted = async (): Promise<void> => {
      for (
        let tick = 0;
        tick < 500 && events.filter((e) => e.endsWith('-start')).length < 2;
        tick += 1
      ) {
        await Promise.resolve();
      }
    };
    const timedOf = (tracker: ReturnType<typeof world>['tracker']): StageCopyTracker => ({
      issue: (number) =>
        op<{ errors: TrackerError }>('timed-issue')(async (ctx) => {
          events.push('issue-start');
          await bothStarted();
          const value = await ctx.use(tracker.issue(number));
          events.push('issue-end');
          return value;
        }),
      pullLabels: (number) =>
        op<{ errors: TrackerError }>('timed-pull-labels')(async (ctx) => {
          events.push('pull-start');
          await bothStarted();
          const value = await ctx.use(tracker.pullLabels(number));
          events.push('pull-end');
          return value;
        }),
      labelPull: (number, change) => tracker.labelPull(number, change),
    });
    for (const source of ['swap', 'open-pr'] as const) {
      events.length = 0;
      const { tracker } = world({ issueLabels: ['stage:green'], pullLabels: ['stage:red'] });
      const end = valueOf(await copyStageToPull(timedOf(tracker), { ...INPUT, source })({}));
      expect(events.slice(0, 2).toSorted()).toStrictEqual(['issue-start', 'pull-start']);
      expect(end.kind).toBe('copied');
    }
  });

  it('[PRSV-73] a failed PR labels read in the parallel pair fails the copy and writes no label, and the logged copy answers undefined (invalid, exceptional)', async () => {
    const { tracker, log } = world({ issueLabels: ['stage:green'], pullLabels: ['stage:red'] });
    tracker.failNext('pullLabels', 'outage');
    expect(valueOf(await copyStageLogged({ tracker, log }, INPUT)({}))).toBeUndefined();
    expect(names(tracker)).not.toContain('labelPull');
    expect(log.events.map((event) => event.event)).toStrictEqual(['stage-copy-failed']);
  });

  it('[PRSV-74] a copy that was never sent answers unsent and is logged (exceptional)', async () => {
    const { tracker, log } = world({ issueLabels: ['stage:green'], pullLabels: ['stage:red'] });
    const error = new TrackerError({
      message: 'low',
      class: 'rate-limited',
      status: undefined,
      write: true,
      refused: 'budget-low',
    });
    const held = {
      ...tracker,
      labelPull: () => async () => Promise.resolve({ kind: 'failure', error } as const),
    };
    expect(valueOf(await copyStageLogged({ tracker: held, log }, INPUT)({}))).toBe('unsent');
    expect(log.events.map((event) => event.event)).toStrictEqual(['stage-copy-failed']);
  });
});
