import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { PICK_WAIT_MS, TrackerError, isoOf } from '@better-effect/zf-model';
import type { IssueSnapshot } from '@better-effect/zf-model';
import type { SkipCode } from '@better-effect/zf-model';
import { releasedLine } from '@better-effect/zf-process-rules';
import { checkLine } from '../src/candidate-check.ts';
import type { CheckInput, LineCheck } from '../src/candidate-check.ts';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import type { SlotPass } from '../src/slot-pass.ts';
import {
  BEAT_AT,
  LIVE_LEASE,
  OTHER_AGENT,
  OTHER_RUN,
  claimBody,
  comment,
} from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig, CandidateSeed } from '../src/testkit/candidate-rig.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleRun,
  sampleSlot,
  sampleSnapshot,
  sampleState,
  sampleVendorPolicy,
  SAMPLE_REPOSITORY,
} from '@better-effect/zf-testkit';

const PAST_AT = '2026-12-18T08:30:00Z';

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

function skipEvents(r: CandidateRig): readonly unknown[] {
  return r.log.events.filter((e) => e.event === 'line-skipped').map((e) => e.detail);
}

function inputOf(patch: Partial<CheckInput> = {}): CheckInput {
  return {
    line: {
      number: 7,
      state: 'red',
      priority: 'priority:P2',
      pull: undefined,
      title: 'item',
      hint: '',
    },
    snapshot: sampleSnapshot({ issue: redIssue(7) }),
    worker: { agentId: SAMPLE_AGENT, model: SAMPLE_MODEL, vendor: 'claude' },
    slotRunID: undefined,
    policy: sampleVendorPolicy(),
    deferral: undefined,
    blocking: 0,
    now: SAMPLE_TIME,
    repository: SAMPLE_REPOSITORY,
    leaseMs: 1_800_000,
    ...patch,
  };
}

async function checked(patch: Partial<CheckInput>, seed: CandidateSeed = {}): Promise<LineCheck> {
  const result = await checkLine(candidateRig(seed).ports, inputOf(patch))({});
  if (result.kind !== 'ok') return panic(new Error(`checkLine did not return: ${result.kind}`));
  return result.value;
}

function withIssue(labels: readonly string[], rest: Parameters<typeof sampleSnapshot>[0] = {}) {
  return sampleSnapshot({ issue: redIssue(7, labels), ...rest });
}

const OPEN_BLOCKER = { number: 9, open: true, labels: [] };
const OPEN_DECISION = { number: 9, open: true, labels: ['kind:decision'] };

describe('candidate skips: unit tests generated from this BDD description: Given the candidates that a slot walks in one pass, When a line is skipped, refused or deferred, or a pass ends, Then each skip carries one code of the closed list with its text of today, the event line-skipped holds both, and the slot keeps the count of each code of its newest pass', () => {
  it('[ADCA-42] each check of a line skips with its code and its text of today: stage moved, polish, waits for the owner, live claim, two blockers, blocked decision, claim ref, unknown state (valid)', async () => {
    const live = comment(
      500,
      PAST_AT,
      claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
      'octo',
      BEAT_AT,
    );
    const parked = comment(
      501,
      PAST_AT,
      releasedLine({
        stage: 'red',
        worker: OTHER_AGENT,
        leaseUntil: 'none',
        reason: 'blocked',
        run: OTHER_RUN,
      }),
    );
    const table: readonly (readonly [LineCheck, SkipCode, string])[] = [
      [await checked({ snapshot: withIssue(['stage:green']) }), 'stage-moved', 'stage moved'],
      [
        await checked({ snapshot: withIssue(['stage:red', 'kind:process-polish']) }),
        'process-polish',
        'process-polish issue',
      ],
      [
        await checked({ snapshot: withIssue(['stage:red', 'wait:owner']) }),
        'wait-owner',
        'waits for the owner',
      ],
      [
        await checked({ snapshot: withIssue(['stage:red', 'wait:batch']) }),
        'not-pickable',
        'Waiting for batch',
      ],
      [
        await checked({ snapshot: withIssue(['stage:red'], { issueComments: [live] }) }),
        'live-claim',
        `live claim of ${OTHER_AGENT} in red`,
      ],
      [
        await checked({ snapshot: withIssue(['stage:red'], { blockers: [OPEN_BLOCKER] }) }),
        'blocker',
        'open blocker that is no decision',
      ],
      [
        await checked({
          line: { ...inputOf().line, state: 'plan-review' },
          snapshot: withIssue(['stage:plan-review'], { blockers: [OPEN_BLOCKER] }),
        }),
        'blocker',
        'open blocker in a review state',
      ],
      [
        await checked({
          snapshot: withIssue(['stage:red'], {
            blockers: [OPEN_DECISION],
            issueComments: [live, parked],
          }),
        }),
        'blocked-decision',
        'blocked on an open decision',
      ],
      [await checked({ line: { ...inputOf().line, state: 'bogus' } }), 'unknown', 'unknown state'],
    ];
    for (const [got, code, why] of table) expect(got).toStrictEqual({ kind: 'skip', code, why });
  });

  it('[ADCA-43] the cheap skips and the deferrals carry their codes, and the event line-skipped holds the code next to the text (valid)', async () => {
    const until = isoOf(SAMPLE_TIME + 600_000);
    const cooldown = candidateRig({
      state: sampleState({
        cooldowns: [{ issue: 7, until, why: 'failed', failures: 1 }],
        slots: [sampleSlot()],
      }),
    });
    await tick(cooldown);
    const failed = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until: isoOf(SAMPLE_TIME - 1000),
            why: 'result-invalid',
            failures: 2,
            failedAt: isoOf(SAMPLE_TIME - 3_600_000),
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    await tick(failed);
    const only = candidateRig({
      state: sampleState({
        caps: { only: [9], maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
        slots: [sampleSlot()],
      }),
    });
    await tick(only);
    const prs = candidateRig({
      state: sampleState({
        caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: 1 },
        counters: { runs: 0, prsOpened: 1, failedAt: [] },
        slots: [sampleSlot()],
      }),
    });
    await tick(prs);
    const young = candidateRig({
      issues: [{ ...redIssue(7), createdAt: isoOf(SAMPLE_TIME - 10_000) }],
    });
    await tick(young);
    expect(skipEvents(cooldown)).toStrictEqual([
      { issue: 7, why: `cooldown until ${until}`, code: 'cooldown' },
    ]);
    expect(skipEvents(failed)).toStrictEqual([
      {
        issue: 7,
        why: `failed 2 runs in 24 hours, pickable again at ${isoOf(SAMPLE_TIME + 82_800_000)}`,
        code: 'cooldown',
      },
    ]);
    expect(skipEvents(only)).toStrictEqual([
      { issue: 7, why: 'not on --only', code: 'not-pickable' },
    ]);
    expect(skipEvents(prs)).toStrictEqual([
      { issue: 7, why: '--max-prs reached', code: 'not-pickable' },
    ]);
    expect(skipEvents(young)).toStrictEqual([
      { issue: 7, why: 'deferred: young-issue', code: 'cooldown' },
    ]);
  });

  it('[ADCA-84] a decision in approval that models decided blocks no state, and the same decision with no decided-by:models label blocks a review state (valid, invalid)', async () => {
    const decided = {
      number: 9,
      open: true,
      labels: ['kind:decision', 'stage:approval', 'decided-by:models'],
    };
    const person = { number: 9, open: true, labels: ['kind:decision', 'stage:approval'] };
    const review = { ...inputOf().line, state: 'plan-review' };
    const reviewIssue = (blockers: (typeof decided)[]) =>
      withIssue(['stage:plan-review'], { blockers });
    expect((await checked({ line: review, snapshot: reviewIssue([decided]) })).kind).not.toBe(
      'skip',
    );
    expect(await checked({ line: review, snapshot: reviewIssue([person]) })).toStrictEqual({
      kind: 'skip',
      code: 'blocker',
      why: 'open blocker in a review state',
    });
    expect(
      (await checked({ snapshot: withIssue(['stage:red'], { blockers: [decided] }) })).kind,
    ).not.toBe('skip');
  });

  it('[ADCA-47] a fresh refusal of the models policy is vendor-rule, a Depends on gap is blocker, a failed dependency repair is unknown, and a released ref that waits is claim-ref (valid, invalid)', async () => {
    const plan = comment(
      400,
      PAST_AT,
      `PLAN READY round=1 planner=${OTHER_AGENT} model=claude-opus-5-5`,
    );
    const policy = await checked({
      line: { ...inputOf().line, state: 'plan-review' },
      snapshot: withIssue(['stage:plan-review'], { issueComments: [plan] }),
      worker: { agentId: SAMPLE_AGENT, model: 'grok-5', vendor: 'grok' },
    });
    expect(policy).toStrictEqual({
      kind: 'skip',
      scope: 'worker',
      code: 'vendor-rule',
      why: 'plan of claude goes to gpt',
    });
    const gap = candidateRig({
      issues: [{ ...redIssue(7), body: 'Depends on #9' }, redIssue(9, ['stage:plan'])],
    });
    await tick(gap);
    expect(skipEvents(gap)).toStrictEqual([
      { issue: 7, why: 'dependency added from the Depends on line', code: 'blocker' },
    ]);
    const broken = candidateRig({ issues: [{ ...redIssue(7), body: 'Depends on #9' }] });
    const down = new TrackerError({ message: 'down', class: 'outage', status: 502, write: false });
    const issue = (n: number): Op<IssueSnapshot, TrackerError> =>
      op<{ errors: TrackerError }>('down-issue')(async (ctx) =>
        n === 9 ? ctx.fail(down) : ctx.use(broken.tracker.issue(n)),
      );
    await tick({ ...broken, ports: { ...broken.ports, tracker: { ...broken.tracker, issue } } });
    expect(skipEvents(broken)).toStrictEqual([
      { issue: 7, why: 'dependency repair failed', code: 'unknown' },
    ]);
  });

  it('[ADCA-44] an idle pass stores the count of each code for the slot, and the next pass replaces it and keeps the idle time (valid)', async () => {
    const busy = sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) });
    const free = sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' });
    const r = candidateRig({ state: sampleState({ slots: [busy, free] }) });
    const at = r.clock.now();
    await tick(r);
    const first = r.memory.passes.get('mbp-worker-2');
    expect(first).toStrictEqual({
      at,
      idleSince: at,
      ended: 'none',
      skips: new Map([['live-claim', 1]]),
    });
    expect(r.memory.passes.has(SAMPLE_SLOT)).toBe(false);
    await r.clock.advance(PICK_WAIT_MS + 1);
    const later = r.clock.now();
    await tick(r);
    expect(r.memory.passes.get('mbp-worker-2')).toStrictEqual({
      at: later,
      idleSince: at,
      ended: 'none',
      skips: new Map([['live-claim', 1]]),
    });
  });

  it('[ADCA-45] a pass with an empty pick list counts empty-list once, and a pass that claims clears the idle time (invalid)', async () => {
    const empty = candidateRig({ numbers: [] });
    await tick(empty);
    expect(empty.memory.passes.get(SAMPLE_SLOT)?.skips).toStrictEqual(new Map([['empty-list', 1]]));
    const claiming = candidateRig();
    claiming.memory.passes.set(SAMPLE_SLOT, {
      at: SAMPLE_TIME - 60_000,
      idleSince: SAMPLE_TIME - 60_000,
      ended: 'none',
      skips: new Map([['empty-list', 1]]),
    });
    expect((await tick(claiming)).claimed).toHaveLength(1);
    expect(claiming.memory.passes.get(SAMPLE_SLOT)).toStrictEqual({
      at: SAMPLE_TIME,
      idleSince: undefined,
      ended: 'claimed',
      skips: new Map(),
    });
  });

  it('[ADCA-46] a snapshot that cannot be read skips with unknown, and a fatal walk keeps the earlier pass of the slot (exceptional)', async () => {
    const unread = candidateRig();
    unread.tracker.failNext('comments', 'invalid-transition');
    await tick(unread);
    expect(skipEvents(unread)).toStrictEqual([
      { issue: 7, why: 'unknown: comments not read', code: 'unknown' },
    ]);
    expect(unread.memory.passes.get(SAMPLE_SLOT)?.skips).toStrictEqual(new Map([['unknown', 1]]));
    const fatal = candidateRig();
    const earlier: SlotPass = {
      at: 1,
      idleSince: 1,
      ended: 'none',
      skips: new Map<SkipCode, number>([['cooldown', 2]]),
    };
    fatal.memory.passes.set(SAMPLE_SLOT, earlier);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      fatal.tracker.failNext('issue', 'credentials-lost');
    }
    expect((await tick(fatal)).fatal).toBe('credentials-lost');
    expect(fatal.memory.passes.get(SAMPLE_SLOT)).toBe(earlier);
    expect(fatal.memory.tally.has(SAMPLE_SLOT)).toBe(false);
  });

  it('[ADCA-48] a hand-off that waits is cooldown and a released ref that waits is claim-ref, each with the text deferred: and the reason (valid)', async () => {
    const released = (reason: 'handoff' | 'done'): string =>
      releasedLine({
        stage: 'red',
        worker: OTHER_AGENT,
        leaseUntil: 'none',
        reason,
        run: OTHER_RUN,
      });
    const claim = comment(
      500,
      PAST_AT,
      claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
    );
    const handoff = candidateRig({
      comments: { 7: [claim, comment(501, '2026-12-18T09:55:00Z', released('handoff'))] },
    });
    await tick(handoff);
    const ref = candidateRig({
      comments: { 7: [claim, comment(501, '2026-12-18T08:40:00Z', released('done'))] },
      refs: ['claim/red-7'],
    });
    await tick(ref);
    expect(skipEvents(handoff)).toStrictEqual([
      { issue: 7, why: 'deferred: handoff', code: 'cooldown' },
    ]);
    expect(skipEvents(ref)).toStrictEqual([
      { issue: 7, why: 'deferred: released-ref', code: 'claim-ref' },
    ]);
  });
});
