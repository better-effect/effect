import { describe, expect, it } from '@rstest/core';
import { isoOf } from '@better-effect/zf-model';
import type { PullSnapshot } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { pathsOf, pullFactsOf, requeueProblem } from '../src/requeue-problem.ts';
import type { RequeueFacts, RequeueSetting, RequeueValues } from '../src/requeue-problem.ts';
import {
  CAUSE,
  MERGED_AT,
  REMOVED_AT,
  approvedPull,
  commentOf,
  ejected,
  linkText,
  patchOf,
  queueEvent,
  sha,
  verdictText,
} from './support/main-care-rig.ts';

const MERGED = Date.parse(MERGED_AT);
const NOW = MERGED + 7_200_000;
const MINUTE = 60_000;
const NOT_OPEN = 'the pull request is not open, trusted, of this repository and ready';
const NO_STAGE = 'the issue is not in the merge stage';
const WAITS = 'a person builds the issue, or it waits on a person or changes the system';
const CLOSED = 'the issue is closed';
const ASKS = 'the newest marker asks a person';
const NO_WORK = 'the issue is a decision, an epic, a tracking issue or process polish';
const HELD = 'a run holds the issue';
const HANDED = 'a run hands the issue off';
const BLOCKED = 'an open issue blocks the issue';
const CLAIMED = 'a worker holds a merge claim';
const NO_LINK = 'the newest ejection has no link to these causes';
const NOT_OLDER = 'the ejection is not older than the repair';
const QUEUED = 'the pull request is in the queue again';
const NO_APPROVAL = 'the head has no approving code review';
const NOT_GREEN = 'the checks of the head are not green';
const CONFLICT = 'the pull request conflicts with main';
const THREAD = 'a thread is open or a change is requested';
const PERSON = 'a path that only a person merges';
const NOT_KNOWN = 'a fact is not known';
const OPEN_CAUSE = 'a cause of the ejection is open';

type Values = Omit<RequeueValues, 'checks' | 'mergeState' | 'paths' | 'pull'>;

interface Over extends Partial<Values>, Partial<RequeueSetting> {
  readonly pull?: PullSnapshot;
  readonly diff?: string;
}

const known = <A>(value: A) => ({ kind: 'known', value }) as const;

const usual = (): Values & RequeueSetting & { pull: PullSnapshot; diff: string } => ({
  pull: approvedPull(70),
  diff: patchOf(['src/other.ts']),
  repairedAt: MERGED,
  openCauses: [],
  issue: { number: 7, state: 'open', labels: ['stage:merge', 'priority:P2'] },
  blockers: [],
  claimRefs: [],
  queue: ejected(70),
  pullComments: [commentOf(1, linkText(CAUSE, REMOVED_AT))],
  issueComments: [commentOf(2, verdictText(sha(70)))],
  threads: 0,
  decision: '',
  causes: [CAUSE],
  now: NOW,
  repository: SAMPLE_REPOSITORY,
  personMerges: ['^ai-sdlc/'],
});

function facts(over: Over = {}): RequeueFacts {
  const all = { ...usual(), ...over };
  return {
    ...pullFactsOf(known(all.pull)),
    paths: pathsOf(all.diff),
    repairedAt: known(all.repairedAt),
    openCauses: known(all.openCauses),
    issue: known(all.issue),
    blockers: known(all.blockers),
    claimRefs: known(all.claimRefs),
    queue: known(all.queue),
    pullComments: known(all.pullComments),
    issueComments: known(all.issueComments),
    threads: known(all.threads),
    decision: known(all.decision),
  };
}

const setting = (over: Over = {}): RequeueSetting => ({ ...usual(), ...over });

const problem = (over: Over): string | undefined => requeueProblem(facts(over), setting(over));

const pull = (over: Partial<PullSnapshot>) => ({ pull: approvedPull(70, over) });

const labels = (...names: readonly string[]) => ({
  issue: { number: 7, state: 'open' as const, labels: [...names] },
});

const claimText = (stage: string, until: number, id = 'r1'): string =>
  `CLAIM worker=cloud/w-1 stage=${stage} lease-until=${isoOf(until)} run=${id}`;

const releasedText = (stage: string, reason: string, id = 'r1'): string =>
  `RELEASED worker=cloud/w-1 stage=${stage} lease-until=${isoOf(NOW)} reason=${reason} run=${id}`;

const said = (...bodies: readonly (readonly [body: string, at: number, trusted?: boolean])[]) => ({
  issueComments: [
    commentOf(2, verdictText(sha(70))),
    ...bodies.map(([body, at, trusted], index) => commentOf(10 + index, body, trusted, isoOf(at))),
  ],
});

const reviews = (...bodies: readonly string[]) => ({
  issueComments: bodies.map((body, index) =>
    commentOf(10 + index, body, true, isoOf(MERGED + index * 1000)),
  ),
});

const check = (name: string, status: string) => ({ name, status, link: '', runId: null });

const checks = (verdict: string | undefined, other = 'success') =>
  pull({
    checks: [
      ...(verdict === undefined ? [] : [check('review/verdict', verdict)]),
      check('unit', other),
    ],
  });

const removedAt = (time: number) => {
  const at = isoOf(time);
  return { queue: ejected(70, at), pullComments: [commentOf(1, linkText(CAUSE, at))] };
};

const change = (from: string, to: string, word = 'rename'): string =>
  `diff --git a/${from} b/${to}\nsimilarity index 90%\n${word} from ${from}\n${word} to ${to}`;

describe('the conditions to queue a pull request again: unit tests generated from this BDD description: Given a pull request that a repaired cause ejected, When the job reads it, Then the first condition that fails is named', () => {
  it('[RQP-01] all conditions hold: no problem (valid)', () => {
    expect(problem({})).toBeUndefined();
  });

  it('[RQP-02] a closed pull request, a merged one, a draft, a fork and an author who is not trusted are no candidate (invalid)', () => {
    for (const over of [
      { state: 'closed' },
      { state: 'merged' },
      { draft: true },
      { headRepository: 'fork/demo' },
      { trusted: false },
    ] as const) {
      expect(problem(pull(over))).toBe(NOT_OPEN);
    }
    expect(problem({ ...pull({ draft: true }), ...labels('stage:green') })).toBe(NOT_OPEN);
  });

  it('[RQP-03] a closed issue, another stage, two stage labels, no stage, wait:owner, system-change and kind:person-built are no candidate (invalid)', () => {
    expect(problem(labels('stage:green'))).toBe(NO_STAGE);
    expect(problem(labels('stage:merge', 'stage:green'))).toBe(NO_STAGE);
    expect(problem(labels('priority:P2'))).toBe(NO_STAGE);
    expect(problem(labels('stage:merge', 'wait:owner'))).toBe(WAITS);
    expect(problem(labels('stage:merge', 'system-change'))).toBe(WAITS);
    expect(problem(labels('stage:merge', 'kind:person-built'))).toBe(WAITS);
    const closed = { number: 7, state: 'closed', labels: ['stage:merge'] } as const;
    expect(problem({ issue: closed })).toBe(CLOSED);
    expect(
      problem({
        ...labels('stage:green'),
        claimRefs: ['refs/heads/claim/merge-7'],
      }),
    ).toBe(NO_STAGE);
  });

  it('[RQP-14] an open issue that blocks the issue stops it, also a decision, and a closed one or a decision by models does not (invalid, valid)', () => {
    const blocker = (open: boolean, ...names: readonly string[]) => ({
      blockers: [{ number: 8, open, labels: [...names] }],
    });
    expect(problem(blocker(true, 'priority:P0'))).toBe(BLOCKED);
    expect(problem(blocker(true, 'kind:decision'))).toBe(BLOCKED);
    expect(problem(blocker(false, 'priority:P0'))).toBeUndefined();
    const byModels = ['kind:decision', 'stage:approval', 'decided-by:models'];
    expect(problem(blocker(true, ...byModels))).toBeUndefined();
    const mixed = [...blocker(false).blockers, ...blocker(true).blockers];
    expect(problem({ blockers: mixed })).toBe(BLOCKED);
  });

  it('[RQP-15] a decision, an epic, a tracking issue and process polish are no candidate (invalid)', () => {
    for (const kind of [
      'kind:decision',
      'epic',
      'kind:tracking',
      'kind:sweep-log',
      'kind:question-queue',
      'kind:process-polish',
    ]) {
      expect(problem(labels('stage:merge', kind))).toBe(NO_WORK);
    }
    expect(problem(labels('stage:merge', 'kind:bug', 'epic:ze-factory'))).toBeUndefined();
  });

  it('[RQP-16] a live claim of a run in any stage stops it, and an ended one, a released one and one of a stranger do not (invalid, valid)', () => {
    const start = NOW - 10 * MINUTE;
    for (const stage of ['merge', 'code-review', 'green']) {
      expect(problem(said([claimText(stage, NOW + MINUTE), start]))).toBe(HELD);
      expect(problem(said([claimText(stage, NOW), start]))).toBeUndefined();
      expect(problem(said([claimText(stage, NOW + MINUTE), start, false]))).toBeUndefined();
    }
    const claimed = [claimText('green', NOW + MINUTE), start] as const;
    const ended = [releasedText('green', 'blocked'), start + MINUTE] as const;
    const stray = [releasedText('green', 'blocked', 'r9'), start + MINUTE] as const;
    expect(problem(said(claimed, ended))).toBeUndefined();
    expect(problem(said(claimed, stray))).toBe(HELD);
    expect(
      problem(said([claimText('merge', NOW + 90 * MINUTE), NOW - 61 * MINUTE])),
    ).toBeUndefined();
  });

  it('[RQP-17] a hand-off of the merge stage less than a minute ago stops it, because its label can still move (invalid, valid)', () => {
    const after = (ms: number, stage = 'merge', reason = 'handoff') =>
      problem(
        said(
          [claimText(stage, NOW + MINUTE), NOW - 10 * MINUTE],
          [releasedText(stage, reason), NOW - ms],
        ),
      );
    expect(after(1000)).toBe(HANDED);
    expect(after(MINUTE - 1000)).toBe(HANDED);
    expect(after(MINUTE)).toBeUndefined();
    expect(after(1000, 'code-review')).toBeUndefined();
    expect(after(1000, 'merge', 'blocked')).toBeUndefined();
  });

  it('[RQP-04] a claim ref of the merge stage stops it, and a claim of another issue or stage does not (invalid, valid)', () => {
    expect(problem({ claimRefs: ['refs/heads/claim/merge-7'] })).toBe(CLAIMED);
    expect(problem({ claimRefs: ['claim/merge-7'] })).toBe(CLAIMED);
    const others = ['merge-70', 'merge-17', 'green-7'].map((name) => `refs/heads/claim/${name}`);
    expect(problem({ claimRefs: others })).toBeUndefined();
  });

  it('[RQP-05] a newer ejection than the link, in each order of the events, a link of other causes, no link and a link of no trusted author stop it (invalid, valid)', () => {
    const newer = isoOf(MERGED - 60_000);
    const first = ejected(70);
    const later = [queueEvent('added', newer), queueEvent('removed', newer, 'failed_checks')];
    expect(problem({ queue: { ...first, events: [...first.events, ...later] } })).toBe(NO_LINK);
    expect(problem({ queue: { ...first, events: [...later, ...first.events] } })).toBe(NO_LINK);
    expect(problem({ queue: { ...first, events: first.events.toReversed() } })).toBeUndefined();
    const both = [commentOf(1, linkText(CAUSE, REMOVED_AT, 6))];
    expect(problem({ pullComments: both })).toBe(NO_LINK);
    expect(problem({ causes: [CAUSE, 6] })).toBe(NO_LINK);
    expect(problem({ causes: [CAUSE, 6], pullComments: both })).toBeUndefined();
    for (const pullComments of [
      [commentOf(1, linkText(6, REMOVED_AT))],
      [],
      [commentOf(1, linkText(CAUSE, REMOVED_AT), false)],
    ]) {
      expect(problem({ pullComments })).toBe(NO_LINK);
    }
  });

  it('[RQP-06] an ejection after the merge of the repair and one at the same time stop it, and one before does not (invalid, valid)', () => {
    expect(problem(removedAt(MERGED + 1000))).toBe(NOT_OLDER);
    expect(problem(removedAt(MERGED))).toBe(NOT_OLDER);
    expect(problem(removedAt(MERGED - 1000))).toBeUndefined();
  });

  it('[RQP-07] an added event after the removal and a queue entry stop it (invalid, valid)', () => {
    const out = ejected(70);
    const after = (time: number) => ({
      queue: { ...out, events: [...out.events, queueEvent('added', isoOf(time))] },
    });
    expect(problem(after(Date.parse(REMOVED_AT) + 1000))).toBe(QUEUED);
    expect(problem(after(Date.parse(REMOVED_AT)))).toBeUndefined();
    expect(problem({ queue: { ...out, entry: 'QUEUED' } })).toBe(QUEUED);
  });

  it('[RQP-08] only the newest code review verdict counts, of two in one second each one, it approves, and its sha is the head of the pull request and of the queue (invalid, valid)', () => {
    const head = sha(70);
    const old = sha(69);
    const refused = verdictText(head, 'CHANGES_REQUESTED');
    for (const bodies of [
      [],
      [verdictText(old)],
      [verdictText(head, 'APPROVED', 'red-review')],
      [verdictText(head), refused],
      [verdictText(head), verdictText(old)],
    ]) {
      expect(problem(reviews(...bodies))).toBe(NO_APPROVAL);
    }
    expect(problem({ queue: { ...ejected(70), headSha: sha(71) } })).toBe(NO_APPROVAL);
    expect(problem(pull({ headSha: sha(71) }))).toBe(NO_APPROVAL);
    expect(problem({ issueComments: [commentOf(2, verdictText(head), false)] })).toBe(NO_APPROVAL);
    for (const bodies of [
      [refused, verdictText(head)],
      [verdictText(head), verdictText(head, 'CHANGES_REQUESTED', 'plan-review')],
    ]) {
      expect(problem(reviews(...bodies))).toBeUndefined();
    }
    const tied = (one: string, two: string) => ({
      issueComments: [commentOf(3, one)],
      pullComments: [commentOf(1, linkText(CAUSE, REMOVED_AT)), commentOf(4, two)],
    });
    expect(problem(tied(refused, verdictText(head)))).toBe(NO_APPROVAL);
    expect(problem(tied(verdictText(head), refused))).toBe(NO_APPROVAL);
    expect(problem(tied(verdictText(head), verdictText(head)))).toBeUndefined();
    const onPull = [commentOf(1, linkText(CAUSE, REMOVED_AT)), commentOf(3, verdictText(head))];
    expect(problem({ issueComments: [], pullComments: onPull })).toBeUndefined();
  });

  it('[RQP-09] a missing or failed review/verdict and a failed check stop it, a pending check is not known, and a skipped one is fine (invalid, valid)', () => {
    for (const over of [
      checks(undefined),
      checks('failure'),
      checks('skipped'),
      checks('success', 'failure'),
    ]) {
      expect(problem(over)).toBe(NOT_GREEN);
    }
    for (const over of [
      checks('pending'),
      checks('success', 'pending'),
      checks('success', 'a new word'),
      checks('failure', 'pending'),
    ]) {
      expect(problem(over)).toBe(NOT_KNOWN);
    }
    expect(problem(checks('success', 'skipped'))).toBeUndefined();
    for (const name of ['review/verdict-old', 'verdict', 'Review/Verdict']) {
      expect(problem(pull({ checks: [check(name, 'success')] }))).toBe(NOT_GREEN);
    }
  });

  it('[RQP-10] DIRTY, one open thread and CHANGES_REQUESTED stop it, and a merge state that the tracker still computes is not known (invalid, valid)', () => {
    expect(problem(pull({ mergeState: 'dirty' }))).toBe(CONFLICT);
    expect(problem(pull({ mergeState: 'DIRTY' }))).toBe(CONFLICT);
    expect(problem(pull({ mergeState: 'behind' }))).toBeUndefined();
    for (const mergeState of ['unknown', 'UNKNOWN', '']) {
      expect(problem(pull({ mergeState }))).toBe(NOT_KNOWN);
    }
    expect(problem({ threads: 1 })).toBe(THREAD);
    expect(problem({ decision: 'CHANGES_REQUESTED' })).toBe(THREAD);
    expect(problem({ decision: 'APPROVED' })).toBeUndefined();
  });

  it('[RQP-11] a path of a person stops it: changed, added, deleted, moved, copied, quoted and in no known form (invalid, valid)', () => {
    const at = 'diff --git a/ai-sdlc/x.md b/ai-sdlc/x.md';
    for (const diff of [
      patchOf(['ai-sdlc/x.md']),
      patchOf(['src/a.ts', 'ai-sdlc/x.md']),
      `${at}\nnew file mode 100644`,
      `${at}\ndeleted file mode 100644`,
      change('ai-sdlc/x.md', 'docs/x.md'),
      change('docs/x.md', 'ai-sdlc/x.md'),
      change('docs/o', 'ai-sdlc/m b/n'),
      change('docs/o', 'ai-sdlc/m b/n', 'copy'),
      `${patchOf(['src/a.ts'])}\ndiff --git src/b.ts src/b.ts`,
      String.raw`diff --git a/docs/x "b/ai-sdlc/\303\251 b/z"`,
      String.raw`diff --git "a/docs/\303\251.md" "b/docs/\303\251.md"`,
    ]) {
      expect(problem({ diff })).toBe(PERSON);
    }
    const locks = { personMerges: ['\\.lock$'] };
    expect(problem({ ...locks, diff: change('p.lock', 'q b/r') })).toBe(PERSON);
    for (const free of ['docs/ai-sdlc/x.md', 'AI-SDLC/x.md', 'docs b/ai-sdlc/x.md']) {
      expect(problem({ diff: patchOf([free]) })).toBeUndefined();
    }
    const inside = `${patchOf(['src/a.ts'])}\n+rename from ai-sdlc/x.md\n diff --git a/ai-sdlc/x`;
    expect(problem({ diff: inside })).toBeUndefined();
    const two = { personMerges: ['^AGENTS\\.md$', '^ai-sdlc/'], diff: patchOf(['ai-sdlc/x.md']) };
    expect(problem(two)).toBe(PERSON);
    for (const names of ['a/ai-sdlc/x.md b/docs/x.md', 'a/docs/x.md b/ai-sdlc/x.md']) {
      expect(problem({ diff: `diff --git ${names}` })).toBe(PERSON);
    }
  });

  it('[RQP-12] an empty diff and one with no file are not known, never an empty list of paths (exceptional)', () => {
    expect(problem({ diff: '' })).toBe(NOT_KNOWN);
    expect(problem({ diff: 'src/a.ts' })).toBe(NOT_KNOWN);
  });

  it('[RQP-19] each fact alone that is not known stops the pull request, also beside another problem (exceptional)', () => {
    const all = facts();
    const names = Object.keys(all);
    expect(requeueProblem(all, setting())).toBeUndefined();
    expect(names).toHaveLength(14);
    for (const name of names) {
      const one = { ...all, [name]: { kind: 'unknown' } };
      expect([name, requeueProblem(one, setting())]).toStrictEqual([name, NOT_KNOWN]);
      const closed = { ...facts({ claimRefs: ['claim/merge-7'] }), [name]: { kind: 'unknown' } };
      expect(requeueProblem(closed, setting())).toBe(NOT_KNOWN);
    }
    const lost = pullFactsOf({ kind: 'unknown' });
    expect(Object.values(lost).map(({ kind }) => kind)).toStrictEqual([
      'unknown',
      'unknown',
      'unknown',
    ]);
  });

  it('[RQP-20] a cause of the ejection with an open issue stops it, also when no link names it (invalid)', () => {
    expect(problem({ openCauses: [6] })).toBe(OPEN_CAUSE);
  });

  it('[RQP-18] a marker that takes the item out of merge ends the approval before it, also when the label did not move (invalid, valid)', () => {
    const approved = commentOf(2, verdictText(sha(70)));
    const at = (body: string, ms: number) =>
      commentOf(3, body, true, isoOf(Date.parse(approved.createdAt) + ms));
    const link = commentOf(1, linkText(CAUSE, REMOVED_AT));
    for (const body of [
      'MERGE WITHDRAWN: a comment has no answer',
      'MERGE CHECK FAILED unit',
      'MERGE CONFLICT',
      'QUEUE EJECTED failed_checks',
      `FROZEN LINE MISSING sha=${sha(1)} verdict=none`,
    ]) {
      expect(problem({ issueComments: [approved, at(body, 1000)] })).toBe(NO_APPROVAL);
      expect(problem({ issueComments: [approved, at(body, 0)] })).toBe(NO_APPROVAL);
      expect(problem({ pullComments: [link, at(body, 1000)] })).toBe(NO_APPROVAL);
      expect(problem({ issueComments: [at(body, -1000), approved] })).toBeUndefined();
      const stranger = { ...at(body, 1000), trusted: false };
      expect(problem({ issueComments: [approved, stranger] })).toBeUndefined();
    }
    for (const body of ['QUEUE RETRY the group ahead failed', `QUEUED sha=${sha(70)}`]) {
      expect(problem({ issueComments: [approved, at(body, 1000)] })).toBeUndefined();
    }
  });

  it('[RQP-13] a marker that asks a person stops it when it is the newest one of the issue or of the pull request (invalid, valid)', () => {
    const head = sha(70);
    const link = linkText(CAUSE, REMOVED_AT);
    const at = (id: number, body: string, trusted = true) =>
      commentOf(id, body, trusted, isoOf(MERGED + id * 1000));
    const issue = (...bodies: readonly string[]) => ({
      issueComments: [verdictText(head), ...bodies].map((body, index) => at(index, body)),
    });
    for (const asks of [
      `READY FOR OWNER MERGE sha=${head}`,
      'NEEDS-HUMAN hold: look at it',
      'QUESTION\nWhich one?',
      '## Q12: Which one?',
      'MODELS DISAGREE: two picks',
    ]) {
      expect(problem(issue(asks))).toBe(ASKS);
      expect(problem(issue(asks, 'TRACE worker=w model=m', 'a text'))).toBe(ASKS);
      expect(problem(issue(asks, 'ANSWER Q12 (owner): A'))).toBeUndefined();
      expect(problem({ pullComments: [at(1, link), at(2, asks)] })).toBe(ASKS);
      expect(problem({ pullComments: [at(1, link), at(2, asks, false)] })).toBeUndefined();
    }
    expect(
      problem({ ...issue('QUESTION'), pullComments: [at(1, link), at(9, 'QUEUED sha=x')] }),
    ).toBe(ASKS);
  });
});
