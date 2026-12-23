import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { orphanWaitOf } from '../src/orphan-wait.ts';
import { checkLine } from '../src/candidate-check.ts';
import type { CheckInput, LineCheck } from '../src/candidate-check.ts';
import { claimForFreeSlots } from '../src/candidates.ts';
import { clearReleasedRef } from '../src/claim.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import {
  BEAT_AT,
  LIVE_LEASE,
  OTHER_AGENT,
  OTHER_RUN,
  claimBody,
  comment,
} from '../src/testkit/claim-rig.ts';
import { WIP_TEXT, candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  sampleSnapshot,
  sampleVendorPolicy,
} from '@better-effect/zf-testkit';

const REF = 'claim/red-7';
const ORPHAN_REF_WAIT_MS = 600_000;
const REAL_FILE = readFileSync(
  path.join(import.meta.dirname, '../../../../ai-sdlc/common-knowledge/limits.md'),
  'utf8',
);
const WAITING = `${WIP_TEXT}- \`orphan-ref-wait\`: 10 minutes. The wait of an orphan ref.\n`;
const PAST_AT = '2026-12-18T08:30:00Z';

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') return panic(new Error(`tick did not return: ${result.kind}`));
  return result.value;
}

function methods(r: CandidateRig): readonly string[] {
  return r.tracker.calls.map((call) => call.method);
}

function inputOf(patch: Partial<CheckInput> = {}, waiting = true): CheckInput {
  return {
    line: {
      number: 7,
      state: 'red',
      priority: 'priority:P2',
      pull: undefined,
      title: 'item',
      hint: '',
    },
    snapshot: sampleSnapshot({ issue: redIssue(7), claimRefs: [`refs/heads/${REF}`] }),
    worker: { agentId: SAMPLE_AGENT, model: SAMPLE_MODEL, vendor: 'claude' },
    slotRunID: undefined,
    policy: sampleVendorPolicy(),
    deferral: undefined,
    blocking: 0,
    now: 1_800_000_000_000,
    leaseMs: 1_800_000,
    repository: 'octo/repo',
    ...(waiting ? { orphanWaitMs: ORPHAN_REF_WAIT_MS } : {}),
    ...patch,
  };
}

async function checked(r: CandidateRig, input: CheckInput): Promise<LineCheck> {
  const result = await checkLine(r.ports, input)({});
  if (result.kind !== 'ok') return panic(new Error(`check did not return: ${result.kind}`));
  return result.value;
}

describe('orphan claim ref: unit tests generated from this BDD description: Given a claim ref of a stage with no claim marker of that stage, When a slot lists the item, Then the item waits ten minutes in memory, the ref is deleted when no claim has appeared, and a claim that appears keeps the ref and the item skipped', () => {
  it('[ADOP-01] an orphan ref defers the item for ten minutes with the reason orphan-ref (valid)', async () => {
    const r = candidateRig({ refs: [REF], limitsText: WAITING });
    const first = await tick(r);
    expect(first.claimed).toStrictEqual([]);
    const deferral = r.memory.deferrals.get(7);
    expect(deferral?.why).toBe('orphan-ref');
    expect((deferral?.until ?? 0) - r.clock.now()).toBe(ORPHAN_REF_WAIT_MS);
    expect(methods(r)).not.toContain('deleteRef');
  });

  it('[ADOP-02] the orphan ref is deleted and the item is claimed after the wait (valid)', async () => {
    const r = candidateRig({ refs: [REF], limitsText: WAITING });
    await tick(r);
    await r.clock.advance(ORPHAN_REF_WAIT_MS + 1_000);
    const second = await tick(r);
    expect(second.claimed.map((each) => each.issue)).toStrictEqual([7]);
    const calls = methods(r);
    expect(calls).toContain('deleteRef');
    expect(calls.indexOf('deleteRef')).toBeLessThan(calls.lastIndexOf('createRef'));
  });

  it('[ADOP-03] the ref stays and the item waits while the wait runs (invalid)', async () => {
    const r = candidateRig({ refs: [REF], limitsText: WAITING });
    await tick(r);
    await r.clock.advance(ORPHAN_REF_WAIT_MS - 60_000);
    const second = await tick(r);
    expect(second.claimed).toStrictEqual([]);
    expect(methods(r)).not.toContain('deleteRef');
  });

  it('[ADOP-04] a live claim of another worker that appears during the wait keeps the ref (exceptional)', async () => {
    const r = candidateRig({ refs: [REF], limitsText: WAITING });
    await tick(r);
    r.tracker.addComment(
      7,
      comment(
        500,
        BEAT_AT,
        claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE, worker: OTHER_AGENT }),
        'octo',
        BEAT_AT,
      ),
    );
    await r.clock.advance(ORPHAN_REF_WAIT_MS + 1_000);
    const second = await tick(r);
    expect(second.claimed).toStrictEqual([]);
    expect(methods(r)).not.toContain('deleteRef');
    expect(r.tracker.refs()).toContain(REF);
  });

  it('[ADOP-05] a claim marker of another stage does not hide the orphan ref of this stage (valid)', async () => {
    const r = candidateRig({
      refs: [REF],
      limitsText: WAITING,
      comments: {
        7: [
          comment(
            500,
            PAST_AT,
            claimBody({ stage: 'plan', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
          ),
        ],
      },
    });
    const done = await checked(r, inputOf());
    expect(done.kind === 'defer' ? done.deferral.why : done.kind).toBe('orphan-ref');
  });

  it('[ADOP-06] clearReleasedRef keeps the ref when a claim appeared after the check, and deletes it when none did (exceptional)', async () => {
    const quiet = candidateRig({ refs: [REF], limitsText: WAITING });
    const gone = await clearReleasedRef(quiet.ports, {
      issue: 7,
      state: 'red',
      seenClaimId: undefined,
    })({});
    expect(gone.kind === 'ok' ? gone.value : gone.kind).toBe('go');
    expect(quiet.tracker.refs()).not.toContain(REF);
    const raced = candidateRig({
      refs: [REF],
      comments: {
        7: [
          comment(
            500,
            PAST_AT,
            claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
          ),
        ],
      },
    });
    const kept = await clearReleasedRef(raced.ports, {
      issue: 7,
      state: 'red',
      seenClaimId: undefined,
    })({});
    expect(kept.kind === 'ok' ? kept.value : kept.kind).toBe('newer-claim');
    expect(raced.tracker.refs()).toContain(REF);
  });

  it('[ADOP-07] a delete that fails leaves the ref and the item is not claimed (exceptional)', async () => {
    const r = candidateRig({ refs: [REF], limitsText: WAITING });
    await tick(r);
    for (let attempt = 0; attempt < 4; attempt += 1) r.tracker.failNext('deleteRef', 'outage');
    await r.clock.advance(ORPHAN_REF_WAIT_MS + 1_000);
    const second = await tick(r);
    expect(second.claimed).toStrictEqual([]);
    expect(methods(r)).not.toContain('createRef');
  });

  it('[ADOP-08] with no orphan-ref-wait line an orphan ref keeps the item skipped and is never deleted (invalid)', async () => {
    const r = candidateRig({ refs: [REF] });
    expect((await tick(r)).claimed).toStrictEqual([]);
    await r.clock.advance(ORPHAN_REF_WAIT_MS * 3);
    expect((await tick(r)).claimed).toStrictEqual([]);
    expect(r.memory.deferrals.get(7)).toBeUndefined();
    expect(methods(r)).not.toContain('deleteRef');
    const done = await checked(r, inputOf({}, false));
    expect(done).toStrictEqual({
      kind: 'skip',
      code: 'claim-ref',
      why: 'claim ref claim/red-7 is ambiguous',
    });
  });

  it('[ADOP-09] orphanWaitOf reads minutes from the limits text and gives undefined for a missing, zero or bad line (exceptional)', () => {
    expect(orphanWaitOf(WAITING)).toBe(ORPHAN_REF_WAIT_MS);
    expect(orphanWaitOf(WIP_TEXT)).toBeUndefined();
    expect(orphanWaitOf('- `orphan-ref-wait`: 0 minutes. None.\n')).toBeUndefined();
    expect(orphanWaitOf('- `orphan-ref-wait`: soon. Bad.\n')).toBeUndefined();
  });

  it('[ADOP-10] the real limits file sets the wait to ten minutes (valid)', () => {
    expect(orphanWaitOf(REAL_FILE)).toBe(ORPHAN_REF_WAIT_MS);
  });
});
