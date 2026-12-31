import { describe, expect, it } from '@rstest/core';
import { mayWork } from '../src/eligibility.ts';
import type { Eligibility, EligibilitySnapshot, VendorPolicy } from '../src/eligibility.ts';
import type { WorkState } from '@better-effect/zf-model';

const POLICY: VendorPolicy = {
  vendorOf: (model) => (model.startsWith('claude-') ? 'Anthropic' : 'xAI'),
  sameVendorReviewers: ['Anthropic', 'xAI'],
  planReviewerOf: () => undefined,
};
const ANY_REVIEWER: VendorPolicy = { ...POLICY, unknownAuthorsAllowed: true };
const NEW = 'octo/new/worker-1';
const HEAD = 'c'.repeat(40);
const FREE = { kind: 'yes', independence: 'same-vendor' };
const BARRED = { kind: 'no', code: 'not-pickable', why: 'contributor' };
const UNKNOWN = { kind: 'unknown', why: 'author marker without a worker id' };

const claim = (stage: string, who: string, until = '09:30:00Z'): string =>
  `CLAIM stage=${stage} worker=${who} model=claude-sonnet-5-5 lease-until=2026-12-13T${until} step=x head=none`;
const released = (stage: string, who: string): string =>
  `RELEASED stage=${stage} worker=${who} lease-until=none reason=handoff`;

function snap(comments: readonly string[]): EligibilitySnapshot {
  return {
    labels: [],
    body: '',
    headSha: HEAD,
    issueComments: comments.map((body, index) => ({
      id: index + 1,
      createdAt: new Date(Date.UTC(2026, 11, 13, 9, index)).toISOString(),
      body,
    })),
    pullComments: [],
    reviews: [],
  };
}

function answerFor(
  comments: readonly string[],
  id: string,
  state: WorkState,
  policy: VendorPolicy = POLICY,
): Eligibility {
  const reviewer = { agentId: id, model: 'claude-opus-5-6', vendor: 'Anthropic' };
  return mayWork(snap(comments), reviewer, state, policy);
}

const ROUND_3: readonly string[] = [
  claim('red', 'worker-5'),
  `RED READY round=1 worker=worker-5 model=grok-4.6 sha=${HEAD}`,
  released('red', 'worker-5'),
  claim('red', 'worker-16'),
  `RED READY round=2 worker=worker-16 model=claude-haiku-5-5 sha=${HEAD}`,
  released('red', 'worker-16'),
  claim('green', 'worker-15'),
  released('green', 'worker-15'),
  claim('red', 'worker-17'),
  'DISPUTE ACCEPTED\n\nThe frozen [NZC-43] errors contradicted criterion 2.',
  `RED READY round=3 worker=worker-13 model=claude-haiku-5-5 sha=${HEAD}`,
];

describe('an author marker with no worker id', () => {
  it('[ADEL-68] the red review of #318 is free for a new worker, for the worker of green and for a later claimer, and each worker that claimed red before the marker is refused, also with any reviewer (valid, invalid)', () => {
    for (const id of [NEW, 'worker-15']) {
      expect(answerFor(ROUND_3, id, 'red-review')).toStrictEqual(FREE);
    }
    for (const id of ['worker-5', 'worker-16', 'worker-17', 'worker-13']) {
      expect(answerFor(ROUND_3, id, 'red-review')).toStrictEqual(BARRED);
    }
    const later = [...ROUND_3, claim('red', 'worker-18')];
    expect(answerFor(later, 'worker-18', 'red-review')).toStrictEqual(FREE);
    expect(answerFor(ROUND_3, NEW, 'red-review', ANY_REVIEWER)).toStrictEqual(FREE);
    expect(answerFor(ROUND_3, 'worker-17', 'red-review', ANY_REVIEWER)).toStrictEqual(BARRED);
  });

  it('[ADEL-69] with no claim, a lease that was over, a lease that is no time, a claim of another stage, a later claim or a claim with no worker the marker stays unknown for everyone, and the last second of a lease is in it (invalid, valid)', () => {
    const ready = `RED READY round=1 worker=worker-13 model=claude-haiku-5-5 sha=${HEAD}`;
    const red = claim('red', 'worker-17');
    for (const before of [
      [],
      [claim('red', 'worker-17', '09:00:30Z')],
      [red, claim('red', 'worker-17', '09:01:30Z')],
      [claim('red', 'worker-17', 'none')],
      [claim('green', 'worker-17')],
      [red, 'CLAIM stage=red lease-until=2026-12-13T09:30:00Z'],
    ]) {
      for (const id of [NEW, 'worker-17']) {
        const comments = [...before, 'DISPUTE ACCEPTED', red, ready];
        expect(answerFor(comments, id, 'red-review')).toStrictEqual(UNKNOWN);
      }
    }
    const short = claim('red', 'worker-17', '09:01:00Z');
    const second = [short, 'DISPUTE ACCEPTED', 'DISPUTE ACCEPTED', ready];
    expect(answerFor(second, NEW, 'red-review')).toStrictEqual(UNKNOWN);
    const last = [short, 'DISPUTE ACCEPTED', ready];
    expect(answerFor(last, NEW, 'red-review')).toStrictEqual(FREE);
    const over = claim('red', 'worker-3', '09:00:30Z');
    const takeover = [over, red, 'DISPUTE ACCEPTED', ready];
    expect(answerFor(takeover, NEW, 'red-review')).toStrictEqual(FREE);
    expect(answerFor(takeover, 'worker-3', 'red-review')).toStrictEqual(BARRED);
  });

  it('[ADEL-70] a plan of #1538 and a GREEN READY with no worker id follow the claims of plan and of green, and no claim of red (valid, invalid)', () => {
    const cases = [
      ['plan', 'plan-review', 'PLAN READY round 5. I addressed both findings.', 'planner'],
      ['green', 'code-review', `GREEN READY round=1 sha=${HEAD}`, 'worker'],
    ] as const;
    for (const [stage, state, bare, field] of cases) {
      const word = bare.split(' ').slice(0, 2).join(' ');
      const later = `${word} round=2 ${field}=worker-9 model=claude-opus-5-6 sha=${HEAD}`;
      const comments = [
        claim('red', 'worker-6'),
        claim(stage, 'worker-4'),
        released(stage, 'worker-4'),
        bare,
        later,
      ];
      expect(answerFor(comments, NEW, state)).toStrictEqual(FREE);
      expect(answerFor(comments, 'worker-6', state)).toStrictEqual(FREE);
      expect(answerFor(comments, 'worker-4', state)).toStrictEqual(BARRED);
      expect(answerFor(comments, 'worker-9', state)).toStrictEqual(BARRED);
    }
  });

  it('[ADEL-71] a claim before the marker with an empty worker, with no stage or with an empty stage keeps the marker unknown for everyone, and one after it or an unread claim of another stage does not (invalid, valid)', () => {
    const ready = `RED READY round=1 worker=worker-13 model=claude-haiku-5-5 sha=${HEAD}`;
    const red = claim('red', 'worker-17');
    const lease = 'lease-until=2026-12-13T09:30:00Z';
    const unread = [
      `CLAIM stage=red worker= ${lease}`,
      `CLAIM red worker=worker-5 ${lease}`,
      `CLAIM stage= worker=worker-5 ${lease}`,
    ];
    for (const other of unread) {
      for (const before of [[other], [other, red], [red, other]]) {
        for (const id of [NEW, 'worker-5']) {
          const comments = [...before, 'DISPUTE ACCEPTED', ready];
          expect(answerFor(comments, id, 'red-review')).toStrictEqual(UNKNOWN);
        }
      }
      const after = [red, 'DISPUTE ACCEPTED', other, ready];
      expect(answerFor(after, NEW, 'red-review')).toStrictEqual(FREE);
    }
    const green = `CLAIM stage=green worker= ${lease}`;
    const beside = [green, red, 'DISPUTE ACCEPTED', ready];
    expect(answerFor(beside, NEW, 'red-review')).toStrictEqual(FREE);
  });

  it('[ADEL-72] an empty worker or planner in an author marker or in a plan claim is no worker id (invalid, valid)', () => {
    const empty = `RED READY round=1 worker= model=claude-haiku-5-5 sha=${HEAD}`;
    expect(answerFor([empty], NEW, 'red-review')).toStrictEqual(UNKNOWN);
    const claimed = [claim('red', 'worker-17'), empty];
    expect(answerFor(claimed, 'worker-17', 'red-review')).toStrictEqual(BARRED);
    const planner = `PLAN READY round=1 planner= model=claude-opus-5-6`;
    expect(answerFor([planner], NEW, 'plan-review')).toStrictEqual(UNKNOWN);
    const named = `PLAN READY round=1 planner= worker=worker-9 model=claude-opus-5-6`;
    expect(answerFor([named], 'worker-9', 'plan-review')).toStrictEqual(BARRED);
    const verified = [
      'CLAIM stage=plan worker= model=claude-opus-5-6 lease-until=2026-12-13T09:30:00Z',
      `VERIFIED sha=${HEAD} files=1 command="x" findings=0`,
    ];
    expect(answerFor(verified, NEW, 'plan-review')).toStrictEqual({
      kind: 'unknown',
      why: 'VERIFIED with no plan claim',
    });
  });
});
