import { describe, expect, it } from '@rstest/core';
import {
  askerVendorOf,
  authorModelOf,
  contributorsOf,
  grantFor,
  itemMarkers,
  mayWork,
  roundOf,
  verdictsOf,
} from '../src/eligibility.ts';
import type {
  EligibilityComment,
  EligibilitySnapshot,
  SlotWorker,
  VendorPolicy,
} from '../src/eligibility.ts';
import type { WorkState } from '@better-effect/zf-model';

const VENDORS: Readonly<Record<string, string>> = Object.freeze({
  gpt: 'OpenAI',
  claude: 'Anthropic',
  grok: 'xAI',
});
const POLICY: VendorPolicy = {
  vendorOf: (model) => VENDORS[model.split('-')[0] ?? ''],
  sameVendorReviewers: ['Anthropic'],
  planReviewerOf: (vendor) => (vendor === 'OpenAI' ? 'Anthropic' : undefined),
};
const A = 'octo/mbp/worker-a';
const B = 'octo/mbp/worker-b';
const C = 'octo/mbp/worker-c';
const OPUS = 'claude-opus-5-5';
const SONNET = 'claude-sonnet-5-5';
const GPT = 'gpt-6-luna';
const GROK = 'grok-5';
const HEAD = 'c'.repeat(40);

const worker = (id: string, model: string): SlotWorker => ({
  agentId: id,
  model,
  vendor: POLICY.vendorOf(model) ?? model,
});

function at(n: number): string {
  return new Date(Date.UTC(2026, 11, 18, 9, 0, n)).toISOString().replace('.000Z', 'Z');
}

function note(n: number, body: string, id = n): EligibilityComment {
  return { id, createdAt: at(n), body };
}

function snap(
  issue: readonly string[],
  extra: Partial<EligibilitySnapshot> = {},
): EligibilitySnapshot {
  return {
    labels: [],
    body: '',
    headSha: HEAD,
    issueComments: issue.map((body, index) => note(index + 1, body)),
    pullComments: [],
    reviews: [],
    ...extra,
  };
}

const planReady = (who: string, model: string): string =>
  `PLAN READY round=1 planner=${who} model=${model}`;
const redReady = (who: string, model: string): string =>
  `RED READY round=1 worker=${who} model=${model} sha=${HEAD}`;
const greenReady = (who: string, model: string): string =>
  `GREEN READY round=1 worker=${who} model=${model} sha=${HEAD}`;
const claim = (stage: string, who: string): string =>
  `CLAIM stage=${stage} worker=${who} model=${SONNET} lease-until=2026-12-18T10:30:00Z step=x head=none run=${who}@1`;
const verdict = (
  approved: boolean,
  stage: string,
  reviewer: string,
  level = 'cross-vendor',
  sha = HEAD,
): string =>
  `VERDICT: ${approved ? 'APPROVED' : 'CHANGES_REQUESTED'}\nROUND: 1\nstage=${stage} round=1 reviewer=${reviewer} model=${SONNET} author-model=${GPT} independence=${level} sha=${sha}`;
const grant = (stage: string, head: string, reviewer: string, by: string): string =>
  `REVIEW GRANT stage=${stage} head=${head} reviewer=${reviewer} model=${GPT} by=${by}\nwhy`;

function yes(s: EligibilitySnapshot, w: SlotWorker, state: WorkState): string | null | undefined {
  const answer = mayWork(s, w, state, POLICY);
  return answer.kind === 'yes' ? (answer.independence ?? 'null') : undefined;
}

function why(s: EligibilitySnapshot, w: SlotWorker, state: WorkState): string {
  const answer = mayWork(s, w, state, POLICY);
  return answer.kind === 'yes' ? 'yes' : `${answer.kind}: ${answer.why}`;
}

function coded(s: EligibilitySnapshot, w: SlotWorker, state: WorkState): string {
  const answer = mayWork(s, w, state, POLICY);
  if (answer.kind === 'no') return `${answer.code} ${answer.why}`;
  return answer.kind === 'yes' ? 'yes' : `unknown ${answer.why}`;
}

describe('eligibility: unit tests generated from this BDD description: Given one snapshot of an item with its markers and verdicts, When mayWork is asked for a worker and a state, Then the answer follows what-you-may-work.md: contributors never review, findings bind their author, the vendor level is cross-vendor, same-vendor or granted, and a missing fact is unknown', () => {
  it('[ADEL-01] a reviewer of another vendor than a plan author gets cross-vendor in plan review', () => {
    const s = snap([planReady(A, GPT)]);
    expect(yes(s, worker(B, SONNET), 'plan-review')).toBe('cross-vendor');
  });

  it('[ADEL-02] two Anthropic models review each other as same-vendor', () => {
    const code = snap([greenReady(A, OPUS)]);
    expect(yes(code, worker(B, SONNET), 'code-review')).toBe('same-vendor');
  });

  it('[ADEL-03] a valid grant lets a same-vendor reviewer of OpenAI review the code', () => {
    const s = snap([greenReady(A, GPT), grant('code-review', HEAD, B, C)]);
    expect(yes(s, worker(B, GPT), 'code-review')).toBe('granted');
  });

  it('[ADEL-04] an xAI slot on an OpenAI code review is cross-vendor', () => {
    const s = snap([greenReady(A, GPT)]);
    expect(yes(s, worker(B, GROK), 'code-review')).toBe('cross-vendor');
  });

  it('[ADEL-05] the author of round 1 may write round 2 of the plan', () => {
    const s = snap([planReady(A, GPT), verdict(false, 'plan-review', B)]);
    expect(yes(s, worker(A, GPT), 'plan')).toBe('null');
  });

  it('[ADEL-06] a dispute by the same vendor does not exclude the RED run', () => {
    const s = snap([redReady(A, SONNET), `DISPUTE round=1 worker=${B} model=${SONNET} head=x`]);
    expect(yes(s, worker(B, SONNET), 'red')).toBe('null');
  });

  it('[ADEL-07] merge is yes with no independence level', () => {
    expect(yes(snap([greenReady(A, GPT)]), worker(A, GPT), 'merge')).toBe('null');
  });

  it('[ADEL-08] a decision of an OpenAI asker may be taken by an xAI slot', () => {
    const s = snap([], { body: 'Question\nAsker-vendor: OpenAI\n' });
    expect(yes(s, worker(B, GROK), 'decide')).toBe('null');
  });

  it('[ADEL-09] a reviewer of round 1 may review round 2 of red review', () => {
    const s = snap([redReady(A, GPT), verdict(false, 'red-review', B)]);
    expect(yes(s, worker(B, GROK), 'red-review')).toBe('cross-vendor');
  });

  it('[ADEL-10] a claim and a released marker of a review with no verdict exclude nobody', () => {
    const released = `RELEASED stage=plan-review worker=${B} lease-until=none reason=stopped run=none`;
    const s = snap([planReady(A, GPT), claim('plan-review', B), released]);
    expect(yes(s, worker(B, SONNET), 'plan-review')).toBe('cross-vendor');
  });

  it('[ADEL-11] two markers of one second sort with the lower id first', () => {
    const s: EligibilitySnapshot = {
      ...snap([]),
      issueComments: [
        { id: 9, createdAt: at(1), body: planReady(B, GPT) },
        { id: 2, createdAt: at(1), body: planReady(A, GPT) },
      ],
    };
    expect(itemMarkers(s).map((marker) => marker.id)).toStrictEqual([2, 9]);
    expect(authorModelOf(itemMarkers(s), 'plan')).toBe(GPT);
  });

  it('[ADEL-12] verdicts of the PR comments and the reviews are read with the issue markers', () => {
    const s = snap([redReady(A, GPT)], {
      pullComments: [note(5, verdict(true, 'red-review', B))],
      reviews: [note(6, verdict(false, 'red-review', C), 77)],
    });
    expect(verdictsOf(itemMarkers(s)).map((v) => v.reviewer)).toStrictEqual([B, C]);
    expect(roundOf(verdictsOf(itemMarkers(s)), 'red-review')).toBe(3);
    expect(roundOf(verdictsOf(itemMarkers(s)), 'code-review')).toBe(1);
  });

  it('[ADEL-13] the stage and the reviewer of an old verdict come from the markers before it', () => {
    const s = snap([
      planReady(A, GPT),
      claim('plan-review', B),
      'VERDICT: CHANGES_REQUESTED\nROUND: 1',
    ]);
    const [found] = verdictsOf(itemMarkers(s));
    expect(found?.stage).toBe('plan-review');
    expect(found?.reviewer).toBe(B);
    expect(found?.approved).toBe(false);
  });

  it('[ADEL-14] a grant is found only for its stage, head and reviewer', () => {
    const m = itemMarkers(snap([grant('code-review', HEAD, B, C)]));
    const base = {
      stage: 'code-review' as const,
      head: HEAD,
      agentId: B,
      barred: new Set<string>(),
    };
    expect(grantFor(m, base)?.id).toBe(1);
    expect(grantFor(m, { ...base, head: 'other' })).toBeUndefined();
    expect(grantFor(m, { ...base, stage: 'red-review' })).toBeUndefined();
    expect(grantFor(m, { ...base, agentId: C })).toBeUndefined();
  });

  it('[ADEL-15] the asker vendor needs exactly one named vendor', () => {
    expect(askerVendorOf('Asker-vendor: xAI')).toBe('xai');
    expect(askerVendorOf('Asker-vendor: xAI\nAsker-vendor: XAI')).toBe('xai');
    expect(askerVendorOf('text')).toBeUndefined();
  });

  it('[ADEL-16] the contributors of the tests are the RED READY and the DISPUTE ACCEPTED workers', () => {
    const m = itemMarkers(
      snap([redReady(A, GPT), `DISPUTE ACCEPTED round=1 worker=${C} model=${GPT} sha=${HEAD}`]),
    );
    const found = contributorsOf(m, 'tests');
    expect(found.kind === 'ok' ? [...found.ids] : []).toStrictEqual([A, C]);
  });

  it('[ADEL-17] an earlier contributor stays a contributor: A wrote round 1, B wrote round 2', () => {
    const s = snap([planReady(A, GPT), planReady(B, GPT)]);
    expect(why(s, worker(A, GROK), 'plan-review')).toBe('no: contributor');
    expect(yes(s, worker(C, SONNET), 'plan-review')).toBe('cross-vendor');
  });

  it('[ADEL-18] a VERIFIED marker counts the worker of the plan claim before it as a contributor', () => {
    const verified = `VERIFIED sha=${HEAD} files=2 command="x" findings=0`;
    const s = snap([claim('plan', A), verified]);
    expect(why(s, worker(A, GROK), 'plan-review')).toBe('no: contributor');
  });

  it('[ADEL-19] a reviewer who posted findings never authors a later round, in any state', () => {
    const s = snap([redReady(C, GPT), verdict(false, 'red-review', A)]);
    expect(why(s, worker(A, SONNET), 'green')).toBe('no: wrote findings');
    expect(why(s, worker(A, SONNET), 'red')).toBe('no: wrote findings');
    expect(yes(s, worker(B, SONNET), 'red')).toBe('null');
  });

  it('[ADEL-20] the worker of RED READY does not write the green code', () => {
    const s = snap([redReady(A, GPT)]);
    expect(why(s, worker(A, GPT), 'green')).toBe('no: contributor of the tests');
  });

  it('[ADEL-21] the worker of DISPUTE ACCEPTED does not write the green code', () => {
    const s = snap([`DISPUTE ACCEPTED round=1 worker=${A} model=${GPT} sha=${HEAD}`]);
    expect(why(s, worker(A, GPT), 'green')).toBe('no: contributor of the tests');
  });

  it('[ADEL-22] from round 3 a worker that posted a verdict of the stage may not review it again', () => {
    const s = snap([
      greenReady(A, GPT),
      verdict(false, 'code-review', C),
      verdict(false, 'code-review', B),
    ]);
    expect(why(s, worker(B, GROK), 'code-review')).toBe(
      'no: reviewed this stage before, round >= 3',
    );
    expect(yes(s, worker(C, GROK), 'code-review')).toBeUndefined();
    expect(
      yes(
        snap([greenReady(A, GPT), verdict(false, 'code-review', B)]),
        worker(B, GROK),
        'code-review',
      ),
    ).toBe('cross-vendor');
  });

  it('[ADEL-23] a plan of OpenAI goes to the plan reviewer vendor', () => {
    const s = snap([planReady(A, GPT)]);
    expect(why(s, worker(B, GROK), 'plan-review')).toBe('no: plan of OpenAI goes to Anthropic');
  });

  it('[ADEL-23B] with any reviewer a plan of OpenAI may go to a worker of any vendor, but never to its own contributor', () => {
    const open: VendorPolicy = {
      ...POLICY,
      sameVendorReviewers: ['OpenAI', 'Anthropic', 'xAI'],
      planReviewerOf: () => undefined,
    };
    const s = snap([planReady(A, GPT)]);
    expect(mayWork(s, worker(B, GROK), 'plan-review', open)).toStrictEqual({
      kind: 'yes',
      independence: 'cross-vendor',
    });
    expect(mayWork(s, worker(B, GPT), 'plan-review', open)).toStrictEqual({
      kind: 'yes',
      independence: 'same-vendor',
    });
    expect(mayWork(s, worker(A, GPT), 'plan-review', open)).toStrictEqual({
      kind: 'no',
      code: 'not-pickable',
      why: 'contributor',
    });
  });

  it('[ADEL-24] the same vendor with no reviewer rule and no grant may not review', () => {
    const s = snap([greenReady(A, GPT)]);
    expect(why(s, worker(B, GPT), 'code-review')).toBe('no: same vendor, no grant');
  });

  it('[ADEL-25] a grant for another head does not count', () => {
    const s = snap([greenReady(A, GPT), grant('code-review', 'f'.repeat(40), B, C)]);
    expect(why(s, worker(B, GPT), 'code-review')).toBe('no: same vendor, no grant');
  });

  it('[ADEL-26] a grant given by a contributor or by the reviewer is void', () => {
    const byContributor = snap([greenReady(A, GPT), grant('code-review', HEAD, B, A)]);
    expect(why(byContributor, worker(B, GPT), 'code-review')).toBe('no: same vendor, no grant');
    const byReviewer = snap([greenReady(A, GPT), grant('code-review', HEAD, B, B)]);
    expect(why(byReviewer, worker(B, GPT), 'code-review')).toBe('no: same vendor, no grant');
  });

  it('[ADEL-27] a grant stops serving when a cross-vendor verdict stands on the head', () => {
    const s = snap([
      greenReady(A, GPT),
      grant('code-review', HEAD, B, C),
      verdict(true, 'code-review', C, 'cross-vendor'),
    ]);
    expect(why(s, worker(B, GPT), 'code-review')).toBe('no: same vendor, no grant');
  });

  it('[ADEL-28] a plan grant uses the head plan-r<count>', () => {
    const s = snap([planReady(A, GPT), grant('plan-review', 'plan-r1', B, C)]);
    const asked = mayWork(s, worker(B, GPT), 'plan-review', {
      ...POLICY,
      planReviewerOf: () => undefined,
    });
    expect(asked).toStrictEqual({ kind: 'yes', independence: 'granted' });
  });

  it('[ADEL-29] an author model with no vendor needs a person', () => {
    const s = snap([greenReady(A, 'glm-5')]);
    expect(why(s, worker(B, GROK), 'code-review')).toBe(
      'no: author model has no vendor: ask a person',
    );
  });

  it('[ADEL-30] a decision of the asker vendor is no for a slot of that vendor', () => {
    const s = snap([], { body: 'Asker-vendor: xAI' });
    expect(why(s, worker(B, GROK), 'decide')).toBe('no: asker vendor');
  });

  it('[ADEL-31] a decision with picked-by of the slot vendor is no', () => {
    const s = snap([], { body: 'Asker-vendor: OpenAI', labels: ['picked-by:xAI'] });
    expect(why(s, worker(B, GROK), 'decide')).toBe('no: vendor represented');
  });

  it('[ADEL-32] a decision with two different Asker-vendor lines is no', () => {
    const s = snap([], { body: 'Asker-vendor: OpenAI\nAsker-vendor: xAI' });
    expect(why(s, worker(B, SONNET), 'decide')).toBe('no: asker vendor unknown');
  });

  it('[ADEL-33] a VERIFIED with no plan claim before it is unknown in plan review', () => {
    const s = snap([`VERIFIED sha=${HEAD} files=2 command="x" findings=0`]);
    expect(why(s, worker(B, GROK), 'plan-review')).toBe('unknown: VERIFIED with no plan claim');
  });

  it('[ADEL-34] an old changes-requested verdict with no reviewer is unknown in green', () => {
    const s = snap(['VERDICT: CHANGES_REQUESTED\nROUND: 1']);
    expect(why(s, worker(B, GROK), 'green')).toBe('unknown: findings with no reviewer');
  });

  it('[ADEL-35] a late-round stage with a verdict that names no reviewer is unknown', () => {
    const s = snap([
      greenReady(A, GPT),
      'VERDICT: APPROVED\nROUND: 1\nstage=code-review',
      verdict(false, 'code-review', C),
    ]);
    expect(why(s, worker(B, GROK), 'code-review')).toBe(
      'unknown: a verdict of this stage names no reviewer',
    );
  });

  it('[ADEL-36] an author marker as the last line of another comment is no marker', () => {
    const s = snap([`Answer\n${planReady(A, GPT)}`]);
    expect(itemMarkers(s)).toHaveLength(0);
    expect(contributorsOf(itemMarkers(s), 'plan')).toStrictEqual({ kind: 'ok', ids: new Set() });
  });

  it('[ADEL-37] an empty snapshot in red is yes', () => {
    expect(yes(snap([]), worker(B, GROK), 'red')).toBe('null');
  });

  it('[ADEL-38] a review with no author marker has an unknown author model', () => {
    expect(why(snap([]), worker(B, GROK), 'code-review')).toBe('unknown: no author model');
  });

  it('[ADEL-39] an author marker with no worker id makes the contributors unknown', () => {
    const s = snap([`GREEN READY round=1 model=${GPT}`]);
    expect(why(s, worker(B, GROK), 'code-review')).toBe(
      'unknown: author marker without a worker id',
    );
  });

  it('[ADEL-39B] with any reviewer an author marker with no worker id no longer blocks the review, a known contributor is still refused, and a missing author model stays unknown', () => {
    const open: VendorPolicy = { ...POLICY, unknownAuthorsAllowed: true };
    const s = snap([`GREEN READY round=1 model=${GPT}`]);
    expect(mayWork(s, worker(B, GROK), 'code-review', open)).toStrictEqual({
      kind: 'yes',
      independence: 'waived',
    });
    const mixed = snap([`GREEN READY round=1 worker=${B} model=${GPT}`]);
    expect(mayWork(mixed, worker(B, GROK), 'code-review', open)).toStrictEqual({
      kind: 'no',
      code: 'not-pickable',
      why: 'contributor',
    });
    expect(mayWork(snap([]), worker(B, GROK), 'code-review', open)).toStrictEqual({
      kind: 'unknown',
      why: 'no author model',
    });
    const bare = snap([`GREEN READY round=3 sha=${HEAD}`]);
    expect(mayWork(bare, worker(B, GROK), 'code-review', open)).toStrictEqual({
      kind: 'yes',
      independence: 'waived',
    });
    expect(why(bare, worker(B, GROK), 'code-review')).toBe(
      'unknown: author marker without a worker id',
    );
  });

  it('[ADEL-39C] with any reviewer a known author is still barred from its own work when another author marker names no worker, in both orders, and the others are waived (invalid)', () => {
    const open: VendorPolicy = { ...POLICY, unknownAuthorsAllowed: true };
    const bareFirst = snap([`GREEN READY round=1 model=${GPT}`, greenReady(B, GPT)]);
    const bareLast = snap([greenReady(B, GPT), `GREEN READY round=2 model=${GPT}`]);
    for (const s of [bareFirst, bareLast]) {
      expect(mayWork(s, worker(B, GROK), 'code-review', open)).toStrictEqual({
        kind: 'no',
        code: 'not-pickable',
        why: 'contributor',
      });
      expect(mayWork(s, worker(C, GROK), 'code-review', open)).toStrictEqual({
        kind: 'yes',
        independence: 'waived',
      });
      expect(mayWork(s, worker(C, GROK), 'code-review', POLICY)).toStrictEqual({
        kind: 'unknown',
        why: 'author marker without a worker id',
      });
    }
  });

  it('[ADEL-39D] with any reviewer and no author model every review is waived, and only a usable grant gives granted (invalid)', () => {
    const open: VendorPolicy = { ...POLICY, unknownAuthorsAllowed: true };
    const bare = `GREEN READY round=3 sha=${HEAD}`;
    const s = snap([bare], { workModel: GPT });
    expect(mayWork(s, worker(B, GPT), 'code-review', open)).toStrictEqual({
      kind: 'yes',
      independence: 'waived',
    });
    expect(mayWork(s, worker(B, GROK), 'code-review', open)).toStrictEqual({
      kind: 'yes',
      independence: 'waived',
    });
    const granted = snap([bare, grant('code-review', HEAD, B, C)], { workModel: GPT });
    expect(mayWork(granted, worker(B, GPT), 'code-review', open)).toStrictEqual({
      kind: 'yes',
      independence: 'granted',
    });
    const anthropic = snap([bare], { workModel: OPUS });
    expect(mayWork(anthropic, worker(B, SONNET), 'code-review', open)).toStrictEqual({
      kind: 'yes',
      independence: 'waived',
    });
  });

  it('[ADEL-40] a verdict line that is neither approved nor changes requested is no verdict', () => {
    const s = snap(['VERDICT: MAYBE\nROUND: 1']);
    expect(verdictsOf(itemMarkers(s))).toHaveLength(0);
  });

  it('[ADEL-41] each refusal carries its code and its text of today: the vendor rules are vendor-rule, the two refusals that bar every vendor are unknown, the independence rules that are not about the vendor are not-pickable (valid)', () => {
    const open = (body: string, labels: readonly string[] = []): EligibilitySnapshot =>
      snap([], { body, labels });
    const table: readonly (readonly [string, string])[] = [
      [coded(open('Asker-vendor: xAI'), worker(B, GROK), 'decide'), 'vendor-rule asker vendor'],
      [
        coded(open('Asker-vendor: OpenAI\nAsker-vendor: xAI'), worker(B, SONNET), 'decide'),
        'unknown asker vendor unknown',
      ],
      [
        coded(open('Asker-vendor: OpenAI', ['picked-by:xAI']), worker(B, GROK), 'decide'),
        'vendor-rule vendor represented',
      ],
      [
        coded(snap([greenReady(A, GPT)]), worker(B, GPT), 'code-review'),
        'vendor-rule same vendor, no grant',
      ],
      [
        coded(snap([greenReady(A, 'glm-5')]), worker(B, GROK), 'code-review'),
        'unknown author model has no vendor: ask a person',
      ],
      [
        coded(snap([planReady(A, GPT)]), worker(B, GROK), 'plan-review'),
        'vendor-rule plan of OpenAI goes to Anthropic',
      ],
      [
        coded(snap([redReady(C, GPT), verdict(false, 'red-review', A)]), worker(A, SONNET), 'red'),
        'not-pickable wrote findings',
      ],
      [
        coded(snap([redReady(A, GPT)]), worker(A, GPT), 'green'),
        'not-pickable contributor of the tests',
      ],
      [
        coded(
          snap([
            greenReady(A, GPT),
            verdict(false, 'code-review', C),
            verdict(false, 'code-review', B),
          ]),
          worker(B, GROK),
          'code-review',
        ),
        'not-pickable reviewed this stage before, round >= 3',
      ],
      [
        coded(snap([planReady(A, GPT)]), worker(A, GROK), 'plan-review'),
        'not-pickable contributor',
      ],
    ];
    for (const [got, want] of table) expect(got).toBe(want);
  });

  it('[ADEL-42] an answer that cannot tell stays unknown and carries no code (invalid)', () => {
    const answer = mayWork(snap([]), worker(B, GROK), 'code-review', POLICY);
    expect(answer).toStrictEqual({ kind: 'unknown', why: 'no author model' });
    expect('code' in answer).toBe(false);
  });

  it('[ADEL-43] a review with an author marker that names no worker, and a late round with a verdict that names no reviewer, are unknown and not refusals (exceptional)', () => {
    const bare = mayWork(
      snap([`GREEN READY round=1 model=${GPT}`]),
      worker(B, GROK),
      'code-review',
      POLICY,
    );
    expect(bare).toStrictEqual({ kind: 'unknown', why: 'author marker without a worker id' });
    const late = mayWork(
      snap([
        greenReady(A, GPT),
        'VERDICT: APPROVED\nROUND: 1\nstage=code-review',
        verdict(false, 'code-review', C),
      ]),
      worker(B, GROK),
      'code-review',
      POLICY,
    );
    expect(late.kind).toBe('unknown');
    expect('code' in late).toBe(false);
  });

  const waiver: VendorPolicy = { ...POLICY, unknownAuthorsAllowed: true };

  it('[ADEL-60] under the waiver an OpenAI reviewer of an OpenAI plan is waived, with the real policy of the vendors (valid)', () => {
    const s = snap([planReady(A, GPT)]);
    expect(mayWork(s, worker(B, GPT), 'plan-review', waiver)).toStrictEqual({
      kind: 'yes',
      independence: 'waived',
    });
    expect(mayWork(s, worker(B, GPT), 'plan-review', POLICY)).toStrictEqual({
      kind: 'no',
      code: 'vendor-rule',
      why: 'plan of OpenAI goes to Anthropic',
    });
  });

  it('[ADEL-61] under the waiver a Grok reviewer of an OpenAI plan is waived, because the plan goes to Claude (valid)', () => {
    const s = snap([planReady(A, GPT)]);
    expect(mayWork(s, worker(B, GROK), 'plan-review', waiver)).toStrictEqual({
      kind: 'yes',
      independence: 'waived',
    });
    expect(mayWork(s, worker(B, SONNET), 'plan-review', waiver)).toStrictEqual({
      kind: 'yes',
      independence: 'cross-vendor',
    });
  });

  it('[ADEL-62] under the waiver an Anthropic reviewer of Anthropic work stays same-vendor (valid)', () => {
    const s = snap([greenReady(A, OPUS)]);
    expect(mayWork(s, worker(B, SONNET), 'code-review', waiver)).toStrictEqual({
      kind: 'yes',
      independence: 'same-vendor',
    });
  });

  it('[ADEL-63] with no waiver no answer is waived (invalid)', () => {
    const answers = [
      mayWork(snap([planReady(A, GPT)]), worker(B, GPT), 'plan-review', POLICY),
      mayWork(snap([greenReady(A, GPT)]), worker(B, GPT), 'code-review', POLICY),
      mayWork(snap([`GREEN READY round=1 model=${GPT}`]), worker(B, GROK), 'code-review', POLICY),
      mayWork(snap([]), worker(B, GROK), 'code-review', POLICY),
      mayWork(snap([greenReady(A, GPT)]), worker(B, GROK), 'code-review', POLICY),
    ];
    expect(JSON.stringify(answers)).not.toContain('waived');
  });

  it('[ADEL-64] a waived approved verdict does not block a grant (valid)', () => {
    const s = snap([
      greenReady(A, GPT),
      verdict(true, 'code-review', C, 'waived'),
      grant('code-review', HEAD, B, C),
    ]);
    expect(mayWork(s, worker(B, GPT), 'code-review', waiver)).toStrictEqual({
      kind: 'yes',
      independence: 'granted',
    });
    const better = snap([
      greenReady(A, GPT),
      verdict(true, 'code-review', C, 'same-vendor'),
      grant('code-review', HEAD, B, C),
    ]);
    expect(mayWork(better, worker(B, GPT), 'code-review', waiver)).toStrictEqual({
      kind: 'yes',
      independence: 'waived',
    });
  });

  it('[ADEL-65] a verdict line with independence=waived parses as waived (valid)', () => {
    const found = verdictsOf(itemMarkers(snap([verdict(true, 'code-review', B, 'waived')])));
    expect(found.map((each) => each.independence)).toStrictEqual(['waived']);
  });

  it('[ADEL-66] a waived verdict counts only in a run with the waiver, and reads as no verdict in any other run (exceptional)', () => {
    const s = snap([redReady(A, GPT), verdict(false, 'red-review', B, 'waived')]);
    expect(mayWork(s, worker(B, GROK), 'red', waiver)).toStrictEqual({
      kind: 'no',
      code: 'not-pickable',
      why: 'wrote findings',
    });
    expect(mayWork(s, worker(B, GROK), 'red', POLICY)).toStrictEqual({
      kind: 'yes',
      independence: null,
    });
  });

  const released = (stage: string, who: string): string =>
    `RELEASED stage=${stage} worker=${who} lease-until=none reason=handoff`;

  it('[ADEL-67] [regression] a plan marker of an older runner names its worker in author=, so that worker is the contributor and another worker reviews (valid)', () => {
    const s = snap([`PLAN READY author=${A} model=${GROK} head=${HEAD}`]);
    expect(contributorsOf(itemMarkers(s), 'plan')).toStrictEqual({ kind: 'ok', ids: new Set([A]) });
    expect(why(s, worker(A, SONNET), 'plan-review')).toBe('no: contributor');
    expect(yes(s, worker(B, SONNET), 'plan-review')).toBe('cross-vendor');
  });

  it('[ADEL-68] [regression] an author marker with no worker id that stands inside the lease of a claim of its stage has the worker and the model of that claim (valid)', () => {
    const tests = snap([claim('red', A), `RED READY round=3 sha=${HEAD}`, released('red', A)]);
    expect(contributorsOf(itemMarkers(tests), 'tests')).toStrictEqual({
      kind: 'ok',
      ids: new Set([A]),
    });
    expect(authorModelOf(itemMarkers(tests), 'tests')).toBe(SONNET);
    expect(why(tests, worker(A, GROK), 'red-review')).toBe('no: contributor');
    expect(yes(tests, worker(B, GROK), 'red-review')).toBe('cross-vendor');
    const dispute = snap([claim('red', A), 'DISPUTE ACCEPTED', redReady(A, SONNET)]);
    expect(contributorsOf(itemMarkers(dispute), 'tests')).toStrictEqual({
      kind: 'ok',
      ids: new Set([A]),
    });
  });

  it('[ADEL-69] an author marker with no worker id stays unknown when the claim before it was released, is of another stage, or its lease ended before the marker (invalid)', () => {
    const bare = `RED READY round=3 sha=${HEAD}`;
    const late = `CLAIM stage=red worker=${A} model=${SONNET} lease-until=2026-12-18T09:00:01Z step=x head=none`;
    const noLease = `CLAIM stage=red worker=${A} model=${SONNET}`;
    const cases: readonly (readonly string[])[] = [
      [claim('red', A), released('red', A), bare],
      [claim('red', A), claim('red-review', B), bare],
      [claim('green', A), bare],
      [late, bare],
      [noLease, bare],
    ];
    for (const lines of cases) {
      const s = snap(lines);
      expect(why(s, worker(A, GROK), 'red-review')).toBe(
        'unknown: author marker without a worker id',
      );
      expect(why(s, worker(C, GROK), 'red-review')).toBe(
        'unknown: author marker without a worker id',
      );
    }
  });
});
