import { describe, expect, it } from '@rstest/core';
import type { PullLink } from '@better-effect/tools-pick';
import type { ProcessLayout } from '@better-effect/tools-process-docs';
import type { BoardPull, TrackerComment } from '@better-effect/zf-model';
import type { MergeCheck } from '@better-effect/zf-ports';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { moveOf } from '../src/move.ts';
import type { Move } from '../src/move.ts';
import { isProcessPull, isSyncPull, pullFactsOf } from '../src/pull-facts.ts';
import type { PullFactsInput } from '../src/pull-facts.ts';

const HEAD = '1'.repeat(40);
const MAIN = '2'.repeat(40);
const TREE = '3'.repeat(40);
const HOUR = 3_600_000;

const LAYOUT: ProcessLayout = {
  folder: 'ai-sdlc',
  entry: 'AGENTS.md',
  jobs: 'ze-factory/jobs',
};

const CLEAN: MergeCheck = { kind: 'clean', tree: TREE };

const conflictOn = (...files: readonly string[]): MergeCheck => ({
  kind: 'conflict',
  tree: TREE,
  files,
});

const CONFLICT = conflictOn('src/a.ts', 'src/b.ts');

const TO_GREEN: Move = {
  row: 'code-conflict',
  from: 'code-review',
  to: 'green',
  marker: 'conflict',
};

const back = (from: string, to: string, marker: Move['marker']): Move => ({
  row: 'broken-pr-return',
  from,
  to,
  marker,
});

const at = (offset: number): string => new Date(SAMPLE_TIME + offset).toISOString();

let ids = 0;

function said(body: string, offset: number, trusted = true): TrackerComment {
  ids += 1;
  return {
    id: ids,
    url: `https://github.com/o/r/issues/7#issuecomment-${String(ids)}`,
    author: 'worker',
    createdAt: at(offset),
    updatedAt: at(offset),
    body,
    trusted,
  };
}

const planReady = (offset: number): TrackerComment =>
  said('PLAN READY round=1 planner=cloud/p model=claude-opus-5-6', offset);
const redReady = (offset: number): TrackerComment =>
  said(`RED READY round=1 worker=cloud/i model=claude-sonnet-5-6 sha=${HEAD}`, offset);
const conflictMarker = (offset: number): TrackerComment => said('MERGE CONFLICT', offset);
const failedMarker = (offset: number): TrackerComment => said('CI RED Unit tests', offset);
const claim = (until: number, offset: number): TrackerComment =>
  said(
    `CLAIM stage=code-review worker=w model=m lease-until=${at(until)} step=review head=none run=w@20261221T100000Z`,
    offset,
  );
const released = (offset: number): TrackerComment =>
  said(
    'RELEASED stage=code-review worker=w lease-until=none reason=handoff run=w@20261221T100000Z',
    offset,
  );

interface Given {
  readonly labels?: readonly string[];
  readonly body?: string;
  readonly pull?: Partial<BoardPull>;
  readonly baseBranch?: string | null;
  readonly signals?: BoardPull['signals'] | null;
  readonly merge?: MergeCheck;
  readonly files?: readonly string[];
  readonly layout?: ProcessLayout;
  readonly checks?: PullFactsInput['checks'];
  readonly comments?: readonly TrackerComment[];
  readonly claimRefs?: readonly string[];
  readonly link?: PullLink;
  readonly baseRef?: string;
  readonly updatedAt?: string;
  readonly morePulls?: boolean;
}

const failing = (name: string): NonNullable<PullFactsInput['checks']>[number] => ({
  name,
  status: 'failure',
  link: 'https://github.com/o/r/actions/runs/1',
  runId: 1,
});

function signalsOf(given: Given, merge: MergeCheck): BoardPull['signals'] | undefined {
  if (given.signals === null) return undefined;
  const conflict = merge.kind === 'conflict';
  return (
    given.signals ?? {
      failed: false,
      running: false,
      approved: false,
      conflict,
    }
  );
}

function pullOf(given: Given, merge: MergeCheck): BoardPull {
  const base = given.baseBranch === undefined ? 'main' : given.baseBranch;
  const signals = signalsOf(given, merge);
  return {
    number: 70,
    trusted: true,
    sameRepository: true,
    draft: false,
    branch: 'issue-7',
    headSha: HEAD,
    body: 'Closes #7',
    updatedAt: at(0),
    ...(base === null ? {} : { baseBranch: base }),
    ...(signals === undefined ? {} : { signals }),
    ...given.pull,
  };
}

function issueOf(given: Given): PullFactsInput['issue'] {
  return {
    number: 7,
    title: 'An item',
    labels: given.labels ?? ['stage:code-review'],
    createdAt: at(-48 * HOUR),
    body: given.body ?? '',
    blockedBy: 0,
    blocking: 0,
    ...(given.updatedAt === undefined ? {} : { updatedAt: given.updatedAt }),
  };
}

function inputOf(given: Given): PullFactsInput {
  const merge = given.merge ?? CONFLICT;
  return {
    pull: pullOf(given, merge),
    issue: issueOf(given),
    morePulls: given.morePulls ?? false,
    link: given.link ?? { kind: 'linked', issue: 7 },
    files: given.files ?? ['src/a.ts'],
    layout: given.layout ?? LAYOUT,
    merge,
    mainSha: MAIN,
    checks: given.checks ?? [],
    comments: given.comments ?? [],
    claimRefs: new Set(given.claimRefs),
    baseRef: given.baseRef ?? 'origin/main',
    now: SAMPLE_TIME,
  };
}

const moved = (given: Given): Move | undefined => moveOf(pullFactsOf(inputOf(given)));

const BROKEN: readonly Given[] = [
  { labels: ['stage:code-review'] },
  { labels: ['stage:red-review'] },
  { labels: ['stage:plan-review'] },
  { labels: ['stage:plan'] },
  { labels: ['stage:plan-review'], merge: CLEAN, checks: [failing('Unit tests')] },
  { labels: ['stage:plan'], merge: CLEAN, checks: [failing('Unit tests')] },
];

const everywhere = (given: Given, extra: readonly string[] = []): readonly (Move | undefined)[] =>
  BROKEN.map((broken) =>
    moved({ ...broken, ...given, labels: [...(broken.labels ?? []), ...extra] }),
  );

const NOWHERE = Object.freeze(BROKEN.map(() => undefined));
const ALL = Object.freeze([
  TO_GREEN,
  back('red-review', 'red', 'conflict'),
  back('plan-review', 'plan', 'conflict'),
  back('plan', 'plan', 'conflict'),
  back('plan-review', 'plan', 'failed-check'),
  back('plan', 'plan', 'failed-check'),
]);

const HEAD_FORMS: readonly string[] = [
  `MERGE CONFLICT\nHead: ${HEAD}\nMain: ${MAIN}`,
  `MERGE CONFLICT PR #70 head \`${HEAD}\` conflicts with main (behind 9)`,
  `MERGE CONFLICT PR #70 head ${HEAD.slice(0, 9)} conflicts with main`,
];

describe('the move that the table gives for a broken PR: unit tests generated from this BDD description: Given the facts of one PR, When the job asks for its move, Then only a conflict in code review, a conflict in plan, plan review or red review and a failed check in plan or plan review move an item, and a process PR, a fork, a foreign base, a sync PR, a held item and a claimed item never move', () => {
  it('[PCF-01] a conflict in code review gives the row code-conflict to green (valid)', () => {
    expect(moved({})).toStrictEqual(TO_GREEN);
  });

  it('[PCF-02] a failed check in code review gives no move (invalid)', () => {
    expect(moved({ merge: CLEAN, checks: [failing('Unit tests')] })).toBeUndefined();
  });

  it('[PCF-03] a plan that names each conflicting file stays, with no MERGE CONFLICT marker as on #268 and with one after the plan, and a plan that misses one goes back (invalid, valid)', () => {
    for (const stage of ['plan', 'plan-review']) {
      const labels = [`stage:${stage}`];
      const body = '### src/a.ts\n### src/b.ts\n';
      expect(moved({ labels, body, comments: [planReady(-HOUR)] })).toBeUndefined();
      const comments = [planReady(-2 * HOUR), conflictMarker(-HOUR)];
      expect(moved({ labels, body, comments })).toBeUndefined();
      const missing = { labels, body: '### src/a.ts\n', comments: [planReady(-HOUR)] };
      expect(moved(missing)).toStrictEqual(back(stage, 'plan', 'conflict'));
    }
  });

  it('[PCF-04] a PLAN READY newer than the MERGE CONFLICT keeps the item when the body names each conflicting file, and not when one is missing (invalid, valid)', () => {
    const given = {
      labels: ['stage:plan-review'],
      comments: [conflictMarker(-2 * HOUR), planReady(-HOUR)],
    };
    expect(moved({ ...given, body: '### src/a.ts\n### src/b.ts\n' })).toBeUndefined();
    for (const body of ['### src/a.ts\n', '### src/a.tsx\n### src/b.ts\n']) {
      expect(moved({ ...given, body })).toStrictEqual(back('plan-review', 'plan', 'conflict'));
    }
    for (const body of ['Change src/a.ts, then src/b.ts.', 'src/a.ts src/b.ts']) {
      expect(moved({ ...given, body })).toBeUndefined();
    }
  });

  it('[PCF-05] a conflict in red review goes back to red, and a failed check there gives no move (valid, invalid)', () => {
    const labels = ['stage:red-review'];
    expect(moved({ labels })).toStrictEqual(back('red-review', 'red', 'conflict'));
    expect(moved({ labels, merge: CLEAN, checks: [failing('Unit tests')] })).toBeUndefined();
  });

  it('[PCF-06] only a failed check moves in plan and plan review, and not with a RED READY or a PLAN READY newer than the CI RED (valid, invalid)', () => {
    for (const stage of ['plan', 'plan-review']) {
      const given = {
        labels: [`stage:${stage}`],
        merge: CLEAN,
        checks: [failing('Unit tests')],
      };
      const due = back(stage, 'plan', 'failed-check');
      expect(moved({ ...given, comments: [planReady(-HOUR)] })).toStrictEqual(due);
      expect(moved({ ...given, comments: [redReady(-HOUR)] })).toBeUndefined();
      expect(
        moved({ ...given, comments: [failedMarker(-2 * HOUR), planReady(-HOUR)] }),
      ).toBeUndefined();
      expect(moved({ ...given, checks: [failing('review/verdict')] })).toBeUndefined();
      for (const status of ['success', 'in_progress', 'queued', 'skipped']) {
        expect(moved({ ...given, checks: [{ ...failing('Unit tests'), status }] })).toBeUndefined();
      }
      const passed = { ...failing('Lint'), status: 'success' };
      expect(moved({ ...given, checks: [passed, failing('Unit tests')] })).toStrictEqual(due);
    }
  });

  it('[PCF-07] in plan only the marker is due, and none when a MERGE CONFLICT is newer than the plan (valid, invalid)', () => {
    const labels = ['stage:plan'];
    expect(moved({ labels, comments: [planReady(-HOUR)] })).toStrictEqual(
      back('plan', 'plan', 'conflict'),
    );
    expect(
      moved({
        labels,
        comments: [planReady(-2 * HOUR), conflictMarker(-HOUR)],
      }),
    ).toBeUndefined();
  });

  it('[PCF-08] a conflict in red, green or merge gives no move (invalid)', () => {
    for (const stage of ['red', 'green', 'merge']) {
      expect(moved({ labels: [`stage:${stage}`] })).toBeUndefined();
    }
  });

  it('[PCF-09] a process path as an old or a new path, AGENTS.md, CLAUDE.md, README.md, .claude/ and .gemini/ gives no move, and docs/ai-sdlc-notes.md does (invalid, valid)', () => {
    const lists = [
      ['ai-sdlc/tasks/old.md', 'docs/new.md'],
      ['docs/old.md', 'ai-sdlc/tasks/new.md'],
      ['AGENTS.md'],
      ['CLAUDE.md'],
      ['README.md'],
      ['.claude/settings.json'],
      ['.gemini/config.yaml'],
    ];
    for (const files of lists) {
      expect(isProcessPull(files, LAYOUT)).toBe(true);
      expect(everywhere({ files })).toStrictEqual(NOWHERE);
    }
    expect(everywhere({})).toStrictEqual(ALL);
    expect(isProcessPull(['docs/ai-sdlc-notes.md'], LAYOUT)).toBe(false);
    expect(moved({ files: ['docs/ai-sdlc-notes.md'] })).toStrictEqual(TO_GREEN);
  });

  it('[PCF-10] wait:owner, system-change, kind:person-built, no stage and two stages give no move (invalid)', () => {
    for (const label of ['wait:owner', 'system-change', 'kind:person-built', 'stage:green']) {
      expect(everywhere({}, [label])).toStrictEqual(NOWHERE);
    }
    expect(moved({ labels: ['priority:P1'] })).toBeUndefined();
  });

  it('[PCF-11] a live claim and a claim ref give no move, and an expired or a released claim does not stop it (invalid, valid)', () => {
    expect(moved({ comments: [claim(HOUR, -60_000)] })).toBeUndefined();
    expect(moved({ claimRefs: ['claim/red-7'] })).toBeUndefined();
    expect(moved({ claimRefs: ['claim/red-8'] })).toStrictEqual(TO_GREEN);
    expect(moved({ claimRefs: ['claim/red-17'] })).toStrictEqual(TO_GREEN);
    expect(moved({ claimRefs: ['claim/red-70'] })).toStrictEqual(TO_GREEN);
    expect(everywhere({ claimRefs: ['claim/red-7'] })).toStrictEqual(NOWHERE);
    expect(everywhere({ comments: [claim(HOUR, -60_000)] })).toStrictEqual(NOWHERE);
    expect(moved({ comments: [claim(-HOUR, -3 * HOUR)] })).toStrictEqual(TO_GREEN);
    expect(moved({ comments: [claim(HOUR, -2 * HOUR), released(-HOUR)] })).toStrictEqual(TO_GREEN);
  });

  it('[PCF-12] a fork, a PR to another base and a PR with no base give no move (invalid, exceptional)', () => {
    expect(everywhere({ pull: { sameRepository: false } })).toStrictEqual(NOWHERE);
    expect(everywhere({ baseBranch: 'sync-target' })).toStrictEqual(NOWHERE);
    expect(everywhere({ baseBranch: null })).toStrictEqual(NOWHERE);
    expect(moved({ baseBranch: 'release', baseRef: 'origin/release' })).toStrictEqual(TO_GREEN);
  });

  it('[PCF-13] with no signals a conflict of the merge check moves, and a conflict of the board with a clean check does not (exceptional)', () => {
    expect(moved({ signals: null, merge: CLEAN })).toBeUndefined();
    expect(moved({ signals: null })).toStrictEqual(TO_GREEN);
    const old = {
      failed: false,
      running: false,
      approved: false,
      conflict: true,
    };
    expect(moved({ signals: old, merge: CLEAN })).toBeUndefined();
    expect(moved({ signals: { ...old, conflict: false } })).toBeUndefined();
  });

  it('[PCF-14] a conflict and a failed check together give the conflict (valid)', () => {
    const labels = ['stage:plan-review'];
    expect(moved({ labels, checks: [failing('Unit tests')] })).toStrictEqual(
      back('plan-review', 'plan', 'conflict'),
    );
  });

  it('[PCF-15] a marker of an untrusted login counts for nothing (invalid)', () => {
    const untrusted = said(
      `CLAIM stage=code-review worker=w model=m lease-until=${at(HOUR)} step=review head=none run=w@20261221T100000Z`,
      -60_000,
      false,
    );
    expect(moved({ comments: [untrusted] })).toStrictEqual(TO_GREEN);
    const labels = ['stage:plan'];
    const fake = said('MERGE CONFLICT', -60_000, false);
    expect(moved({ labels, comments: [planReady(-HOUR), fake] })).toStrictEqual(
      back('plan', 'plan', 'conflict'),
    );
  });

  it('[PCF-16] a sync PR gives no move (invalid)', () => {
    const sync = { ...inputOf({}).pull, branch: 'sync/specs' };
    expect(isSyncPull(sync)).toBe(true);
    expect(isSyncPull(inputOf({}).pull)).toBe(false);
    expect(everywhere({ pull: { branch: 'sync/specs' } })).toStrictEqual(NOWHERE);
  });

  it('[PCF-17] the files of the merge tree decide: a head behind main by a process change is no process PR, as #3999 (invalid)', () => {
    const labels = ['stage:red-review'];
    expect(moved({ labels, files: ['ze-factory/support/pick/src/a.ts'] })).toStrictEqual(
      back('red-review', 'red', 'conflict'),
    );
  });

  it('[PCF-18] a page in docs/ of a job package is a process path, and the code, the specs and the runner docs are not (invalid, valid)', () => {
    const pages = [
      ['ze-factory/jobs/heal/docs/task.md'],
      ['ze-factory/jobs/heal/docs/task.md', 'docs/x.md'],
      ['ze-factory/jobs/heal/docs/knowledge/signs.md'],
      ['ze-factory/jobs/heal/src/job.ts', 'ze-factory/jobs/heal/docs/task.md'],
    ];
    for (const files of pages) expect(moved({ files })).toBeUndefined();
    const code = [
      'ze-factory/jobs/heal/src/job.ts',
      'ze-factory/jobs/heal/test/job.spec.ts',
      'ze-factory/docs/runner/jobs.md',
    ];
    for (const file of code) expect(moved({ files: [file] })).toStrictEqual(TO_GREEN);
  });

  it('[PCF-19] with no jobsFolder the entry and the process folder still count, and no path of a job package does (exceptional)', () => {
    const layout: ProcessLayout = { folder: 'ai-sdlc', entry: 'AGENTS.md' };
    expect(isProcessPull(['AGENTS.md'], layout)).toBe(true);
    expect(isProcessPull(['ai-sdlc/tasks/a.md'], layout)).toBe(true);
    expect(isProcessPull(['ze-factory/jobs/heal/docs/task.md'], layout)).toBe(false);
  });

  it('[PCF-20] the same marker for the same head never comes twice, also after a new plan or another marker, and a new head may go back (invalid, valid)', () => {
    for (const body of HEAD_FORMS) {
      const marker = said(body, -3 * HOUR);
      for (const later of [[], [planReady(-HOUR)], [said('PLAN AMENDMENT', -HOUR)]]) {
        const comments = [marker, ...later];
        for (const labels of BROKEN.slice(0, 4).map((given) => given.labels ?? [])) {
          expect(moved({ labels, comments })).toBeUndefined();
        }
      }
    }
    const red = said(`CI RED Gates\nHead: ${HEAD}`, -3 * HOUR);
    for (const given of BROKEN.slice(4)) {
      expect(moved({ ...given, comments: [red] })).toBeUndefined();
    }
    const older = said(`MERGE CONFLICT\nHead: ${'4'.repeat(40)}\nMain: ${MAIN}`, -3 * HOUR);
    expect(moved({ comments: [older] })).toStrictEqual(TO_GREEN);
    expect(moved({ comments: [red] })).toStrictEqual(TO_GREEN);
    const conflicted = said(HEAD_FORMS[0] ?? '', -3 * HOUR);
    const broken = { labels: ['stage:plan-review'], merge: CLEAN, checks: [failing('Unit tests')] };
    expect(moved({ ...broken, comments: [conflicted] })).toStrictEqual(
      back('plan-review', 'plan', 'failed-check'),
    );
    const cut = (length: number): TrackerComment =>
      said(`MERGE CONFLICT PR #70 head ${HEAD.slice(0, length)} conflicts with main`, -3 * HOUR);
    expect(moved({ comments: [cut(7)] })).toBeUndefined();
    expect(moved({ comments: [cut(6)] })).toStrictEqual(TO_GREEN);
    const facts = pullFactsOf(inputOf({ comments: [said(HEAD_FORMS[0] ?? '', -HOUR)] }));
    expect(facts.facts).toContain('returned-before');
  });

  it('[PCF-24] a marker for this head finishes its swap only while the issue did not change after it (valid, invalid)', () => {
    const comments = [said(HEAD_FORMS[0] ?? '', -HOUR)];
    const given = { comments, updatedAt: at(-HOUR + 60_000) };
    expect(moved(given)).toStrictEqual(TO_GREEN);
    expect(moved({ ...given, updatedAt: at(-HOUR + 61_000) })).toBeUndefined();
    expect(moved({ comments })).toBeUndefined();
    expect(moved({ ...given, labels: ['stage:plan'] })).toBeUndefined();
  });

  it('[PCF-21] a check is red by its last run and its own name: never the verdict, the job CI or a cancelled run (valid, invalid)', () => {
    const given = { labels: ['stage:plan-review'], merge: CLEAN };
    const due = back('plan-review', 'plan', 'failed-check');
    for (const status of ['failure', 'timed_out', 'startup_failure', 'error', 'FAILURE']) {
      expect(moved({ ...given, checks: [{ ...failing('Gates'), status }] })).toStrictEqual(due);
    }
    for (const status of ['cancelled', 'stale', 'action_required', 'neutral']) {
      expect(moved({ ...given, checks: [{ ...failing('Gates'), status }] })).toBeUndefined();
    }
    const review = ['CI', 'Verdict', 'review/verdict'].map(failing);
    expect(moved({ ...given, checks: review })).toBeUndefined();
    const named = pullFactsOf(inputOf({ ...given, checks: [...review, failing('Gates')] }));
    expect(named.failedCheck).toBe('Gates');
    const again = { ...failing('Gates'), status: 'success', runId: 2 };
    expect(moved({ ...given, checks: [again, failing('Gates')] })).toBeUndefined();
    expect(moved({ ...given, checks: [failing('Gates'), again] })).toBeUndefined();
    const broke = { ...failing('Gates'), runId: 3 };
    expect(moved({ ...given, checks: [broke, again] })).toStrictEqual(due);
  });

  it('[PCF-22] in plan the job posts nothing over a marker that tells the planner what to do, as on #1687 and #5446 (invalid, valid)', () => {
    const plans = [BROKEN[3] ?? {}, BROKEN[5] ?? {}];
    const steers = [
      'PLAN GAP: src/c.ts — needed',
      'PLAN GAP (lint): src/c.ts',
      'ANSWER (owner, 30 Dec): A',
      'ANSWER Q9 (owner, 30 Dec): A',
      'SETTLED by DL-9: go on',
      'VERDICT: APPROVED\nstage=plan-review',
      'SYNC H14: the spec changed',
      `GREEN READY round=1 worker=w model=m sha=${HEAD}`,
    ];
    for (const given of plans) {
      for (const body of steers) {
        const comments = [planReady(-3 * HOUR), said(body, -2 * HOUR), released(-HOUR)];
        expect(moved({ ...given, comments })).toBeUndefined();
      }
      const verdict = said('VERDICT: CHANGES_REQUESTED\nstage=plan-review', -2 * HOUR);
      expect(moved({ ...given, comments: [planReady(-3 * HOUR), verdict] })).toBeDefined();
      const old = said('MERGE CONFLICT', -2.5 * HOUR);
      const red = failedMarker(-2.5 * HOUR);
      expect(
        moved({ ...given, comments: [planReady(-3 * HOUR), old, red, verdict] }),
      ).toBeUndefined();
      const stranger = said('PLAN GAP: src/c.ts — needed', -2 * HOUR, false);
      expect(moved({ ...given, comments: [planReady(-3 * HOUR), stranger] })).toBeDefined();
    }
  });

  it('[PCF-23] an item whose newest marker asks a person does not move, and it moves after the answer (invalid, valid)', () => {
    const asks = [
      'QUESTION',
      '## Q9: which way?',
      'NEEDS-HUMAN escalation stage=code-review rounds=5',
      'MODELS DISAGREE: A and B',
      `READY FOR OWNER MERGE sha=${HEAD}`,
    ];
    for (const body of asks) {
      const ask = said(body, -2 * HOUR);
      expect(everywhere({ comments: [ask, released(-HOUR)] })).toStrictEqual(NOWHERE);
      expect(pullFactsOf(inputOf({ comments: [ask] })).facts).toContain('waits-for-owner');
      const answer = said('ANSWER (owner, 30 Dec): A', -HOUR);
      expect(moved({ comments: [ask, answer] })).toStrictEqual(TO_GREEN);
    }
    expect(moved({ comments: [said('QUESTION', -HOUR, false)] })).toStrictEqual(TO_GREEN);
  });

  it('[PCF-25] with a second open PR for the issue nothing moves, and the fact stands on the list (invalid)', () => {
    expect(everywhere({ morePulls: true })).toStrictEqual(NOWHERE);
    expect(pullFactsOf(inputOf({ morePulls: true })).facts).toContain('more-pulls');
    expect(pullFactsOf(inputOf({})).facts).not.toContain('more-pulls');
  });

  it('[PCF-26] a check whose last run is cancelled stands on the row and moves nothing (valid, invalid)', () => {
    const given = { labels: ['stage:plan-review'], merge: CLEAN };
    const stopped = { ...failing('Gates'), status: 'cancelled' };
    const passed = { ...failing('Gates'), status: 'success' };
    const factsFor = (...checks: NonNullable<PullFactsInput['checks']>): readonly string[] =>
      pullFactsOf(inputOf({ ...given, checks })).facts;
    for (const status of ['cancelled', 'CANCELLED']) {
      expect(factsFor({ ...stopped, status })).toStrictEqual(['cancelled-check']);
    }
    expect(factsFor(passed, { ...stopped, runId: 2 })).toStrictEqual(['cancelled-check']);
    expect(factsFor(stopped, { ...passed, runId: 2 })).toStrictEqual([]);
    expect(factsFor({ ...passed, runId: 2 }, stopped)).toStrictEqual([]);
    expect(factsFor(failing('Gates'))).toStrictEqual(['failed-check']);
    expect(moved({ ...given, checks: [stopped] })).toBeUndefined();
  });
});
