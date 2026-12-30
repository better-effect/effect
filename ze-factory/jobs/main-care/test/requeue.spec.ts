import { describe, expect, it } from '@rstest/core';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { requeueProblem } from '../src/requeue-problem.ts';
import type { RequeueFacts } from '../src/requeue-problem.ts';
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
const NOT_OPEN = 'the pull request is not open, trusted, of this repository and ready';
const NO_STAGE = 'the issue is not in the merge stage';
const WAITS = 'the issue waits on a person or changes the system';
const CLAIMED = 'a worker holds a merge claim';
const NO_LINK = 'the newest ejection has no link to this cause';
const NOT_OLDER = 'the ejection is not older than the repair';
const QUEUED = 'the pull request is in the queue again';
const NO_APPROVAL = 'the head has no approving code review';
const NOT_GREEN = 'the checks of the head are not green';
const CONFLICT = 'the pull request conflicts with main';
const THREAD = 'a thread is open or a change is requested';
const PERSON = 'a path that only a person merges';
const NO_DIFF = 'the diff cannot be read';

function facts(over: Partial<RequeueFacts> = {}): RequeueFacts {
  return {
    cause: CAUSE,
    repairedAt: MERGED,
    repository: SAMPLE_REPOSITORY,
    pull: approvedPull(70),
    issue: { number: 7, labels: ['stage:merge', 'priority:P2'] },
    claimRefs: [],
    queue: ejected(70),
    pullComments: [commentOf(1, linkText(CAUSE, REMOVED_AT))],
    issueComments: [commentOf(2, verdictText(sha(70)))],
    threads: 0,
    decision: '',
    diff: patchOf(['src/other.ts']),
    personMerges: ['^ai-sdlc/'],
    ...over,
  };
}

const problem = (over: Partial<RequeueFacts>): string | undefined => requeueProblem(facts(over));

const pull = (over: Partial<RequeueFacts['pull']>) => ({ pull: approvedPull(70, over) });

const labels = (...names: readonly string[]) => ({
  issue: { number: 7, labels: [...names] },
});

const reviews = (...bodies: readonly string[]) => ({
  issueComments: bodies.map((body, index) => commentOf(10 + index, body)),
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

const change = (from: string, to: string): string =>
  `diff --git a/${from} b/${to}\nsimilarity index 90%\nrename from ${from}\nrename to ${to}`;

describe('the conditions to queue a pull request again: unit tests generated from this BDD description: Given a pull request that a repaired cause ejected, When the job reads it, Then the first condition that fails is named', () => {
  it('[RQP-01] all ten conditions hold: no problem (valid)', () => {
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

  it('[RQP-03] another stage, two stage labels, no stage, wait:owner and system-change are no candidate (invalid)', () => {
    expect(problem(labels('stage:green'))).toBe(NO_STAGE);
    expect(problem(labels('stage:merge', 'stage:green'))).toBe(NO_STAGE);
    expect(problem(labels('priority:P2'))).toBe(NO_STAGE);
    expect(problem(labels('stage:merge', 'wait:owner'))).toBe(WAITS);
    expect(problem(labels('stage:merge', 'system-change'))).toBe(WAITS);
    expect(
      problem({
        ...labels('stage:green'),
        claimRefs: ['refs/heads/claim/merge-7'],
      }),
    ).toBe(NO_STAGE);
  });

  it('[RQP-04] a claim ref of the merge stage stops it, and a claim of another issue or stage does not (invalid, valid)', () => {
    expect(problem({ claimRefs: ['refs/heads/claim/merge-7'] })).toBe(CLAIMED);
    const others = ['merge-70', 'merge-17', 'green-7'].map((name) => `refs/heads/claim/${name}`);
    expect(problem({ claimRefs: others })).toBeUndefined();
  });

  it('[RQP-05] a newer ejection than the link, a link of another cause, no link and a link of no trusted author stop it (invalid)', () => {
    const newer = isoOf(MERGED - 60_000);
    const first = ejected(70);
    const later = [queueEvent('added', newer), queueEvent('removed', newer, 'failed_checks')];
    expect(problem({ queue: { ...first, events: [...first.events, ...later] } })).toBe(NO_LINK);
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

  it('[RQP-08] only the newest code review verdict counts, it approves, and its sha is the head of the pull request and of the queue (invalid, valid)', () => {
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
    const onPull = [commentOf(1, linkText(CAUSE, REMOVED_AT)), commentOf(3, verdictText(head))];
    expect(problem({ issueComments: [], pullComments: onPull })).toBeUndefined();
  });

  it('[RQP-09] a missing, pending or failed review/verdict, a failed check and a pending check stop it, and a skipped one does not (invalid, valid)', () => {
    for (const over of [
      checks(undefined),
      checks('pending'),
      checks('failure'),
      checks('skipped'),
      checks('success', 'failure'),
      checks('success', 'pending'),
    ]) {
      expect(problem(over)).toBe(NOT_GREEN);
    }
    expect(problem(checks('success', 'skipped'))).toBeUndefined();
  });

  it('[RQP-10] DIRTY, one open thread and CHANGES_REQUESTED stop it (invalid, valid)', () => {
    expect(problem(pull({ mergeState: 'dirty' }))).toBe(CONFLICT);
    expect(problem(pull({ mergeState: 'DIRTY' }))).toBe(CONFLICT);
    expect(problem(pull({ mergeState: 'behind' }))).toBeUndefined();
    expect(problem({ threads: 1 })).toBe(THREAD);
    expect(problem({ decision: 'CHANGES_REQUESTED' })).toBe(THREAD);
    expect(problem({ decision: 'APPROVED' })).toBeUndefined();
  });

  it('[RQP-11] a path of a person stops it: changed, added, deleted, moved away, moved in and quoted (invalid, valid)', () => {
    const at = 'diff --git a/ai-sdlc/x.md b/ai-sdlc/x.md';
    for (const diff of [
      patchOf(['ai-sdlc/x.md']),
      patchOf(['src/a.ts', 'ai-sdlc/x.md']),
      `${at}\nnew file mode 100644`,
      `${at}\ndeleted file mode 100644`,
      change('ai-sdlc/x.md', 'docs/x.md'),
      change('docs/x.md', 'ai-sdlc/x.md'),
      change('docs/o', 'ai-sdlc/m b/n'),
      String.raw`diff --git "a/docs/\303\251.md" "b/docs/\303\251.md"`,
    ]) {
      expect(problem({ diff })).toBe(PERSON);
    }
    const locks = { personMerges: ['\\.lock$'] };
    expect(problem({ ...locks, diff: change('p.lock', 'q b/r') })).toBe(PERSON);
    expect(problem({ diff: patchOf(['docs/ai-sdlc/x.md']) })).toBeUndefined();
    const inside = `${patchOf(['src/a.ts'])}\n+rename from ai-sdlc/x.md\n diff --git a/ai-sdlc/x`;
    expect(problem({ diff: inside })).toBeUndefined();
    const two = { personMerges: ['^AGENTS\\.md$', '^ai-sdlc/'], diff: patchOf(['ai-sdlc/x.md']) };
    expect(problem(two)).toBe(PERSON);
    for (const names of ['a/ai-sdlc/x.md b/docs/x.md', 'a/docs/x.md b/ai-sdlc/x.md']) {
      expect(problem({ diff: `diff --git ${names}` })).toBe(PERSON);
    }
  });

  it('[RQP-12] a diff that cannot be read, an empty one and one with no file are a problem (exceptional)', () => {
    expect(problem({ diff: undefined })).toBe(NO_DIFF);
    expect(problem({ diff: '' })).toBe(NO_DIFF);
    expect(problem({ diff: 'src/a.ts' })).toBe(NO_DIFF);
  });
});
