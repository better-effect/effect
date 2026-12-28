import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimLine } from '@better-effect/zf-process-rules';
import { isoOf } from '@better-effect/zf-model';
import type { TrackerComment, TrackerError } from '@better-effect/zf-model';
import type { TrackerMethods } from '@better-effect/zf-ports';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_TIME,
  sampleIssue,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { beatInputOf, beatOnce, startBeat } from '../src/beat.ts';
import type { BeatInput } from '../src/beat.ts';
import type { BeatEnd } from '../src/claim-types.ts';
import { OTHER_AGENT, claimBody, comment, rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';
import { sampleClaimed } from '../src/testkit/sample-claimed.ts';

const ISSUE = 7;
const REF = 'claim/red-7';
const CLAIM_ID = 100;
const LEASE = '2026-12-18T10:30:00Z';
const OTHER_RUN = `${OTHER_AGENT}@20261218T095900Z`;

function ownClaim(): TrackerComment {
  const body = claimLine({
    stage: 'red',
    worker: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    leaseUntil: LEASE,
    step: 'claim-an-item',
    head: undefined,
    run: SAMPLE_RUN,
  });
  return comment(CLAIM_ID, isoOf(SAMPLE_TIME), body);
}

function otherClaim(): TrackerComment {
  return comment(
    300,
    isoOf(SAMPLE_TIME + 60_000),
    claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE }),
  );
}

function seeded(refs: readonly string[] = [REF]): Rig {
  return rig({
    state: sampleState({
      slots: [
        sampleSlot({
          phase: 'running',
          run: sampleRun({ issue: ISSUE, state: 'red', claimRef: REF, claimCommentId: CLAIM_ID }),
        }),
      ],
    }),
    issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })],
    comments: { [ISSUE]: [ownClaim()] },
    refs,
  });
}

interface Held {
  readonly input: BeatInput;
  readonly heldReads: () => number;
}

function withHeld(
  r: Rig,
  snapshot: readonly TrackerComment[],
  ends: BeatEnd[],
  noRefs = false,
): Held {
  let reads = 0;
  const view: TrackerMethods = {
    ...r.tracker,
    comments: (): Op<readonly TrackerComment[], TrackerError> => {
      reads += 1;
      return async () => Promise.resolve(ok(snapshot));
    },
    ...(noRefs ? { claimRefs: () => async () => Promise.resolve(ok([])) } : {}),
  };
  const tracker = { ...r.tracker, held: view };
  const claimed = sampleClaimed({
    issue: ISSUE,
    state: 'red',
    claimRef: REF,
    claimCommentId: CLAIM_ID,
  });
  const base = beatInputOf(
    { ...r.ports, tracker, core: r.core, cell: r.cell, breakerMs: 300_000 },
    claimed,
    (end) => ends.push(end),
  );
  return { input: base, heldReads: () => reads };
}

function calls(r: Rig, method: string): number {
  return r.tracker.calls.filter((call) => call.method === method).length;
}

async function once(input: BeatInput): Promise<string> {
  const result = await beatOnce(input)({});
  return result.kind === 'ok' ? result.value.kind : result.kind;
}

describe('the beat on the held snapshot: unit tests generated from this BDD description: Given a run that holds a claim and a tracker port with a held view that answers from the snapshot of the held items, When the beat runs, Then it reads the markers through the held view and makes no REST read, it still edits its own lease, a snapshot that shows a newer claim of another run ends the run as ownership-lost with no edit, and the read after a refused ref create goes to the plain port', () => {
  it('[HLD-01] the beat reads the markers from the held view and edits its lease (valid)', async () => {
    const r = seeded();
    const held = withHeld(r, [ownClaim()], []);
    expect(await once(held.input)).toBe('beaten');
    expect(held.heldReads()).toBe(1);
    expect(calls(r, 'comments')).toBe(0);
    expect(calls(r, 'editComment')).toBe(1);
  });

  it('[HLD-02] a held snapshot with a newer claim of another run ends the run with no edit (valid)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const held = withHeld(r, [ownClaim(), otherClaim()], ends);
    expect(await once(held.input)).toBe('lost');
    expect(ends.map((end) => end.kind)).toStrictEqual(['ownership-lost']);
    expect(calls(r, 'editComment')).toBe(0);
  });

  it('[HLD-03] a ref that the held view misses and whose create is refused is read again from the plain port (exceptional)', async () => {
    const r = seeded();
    const held = withHeld(r, [ownClaim()], [], true);
    expect(await once(held.input)).toBe('beaten');
    expect(held.heldReads()).toBe(1);
    expect(calls(r, 'createRef')).toBe(1);
    expect(calls(r, 'comments')).toBe(1);
  });

  it('[HLD-04] a port with no held view reads the markers itself (invalid)', async () => {
    const r = seeded();
    const claimed = sampleClaimed({
      issue: ISSUE,
      state: 'red',
      claimRef: REF,
      claimCommentId: CLAIM_ID,
    });
    const input = beatInputOf(
      { ...r.ports, core: r.core, cell: r.cell, breakerMs: 300_000 },
      claimed,
      () => undefined,
    );
    expect(await once(input)).toBe('beaten');
    expect(calls(r, 'comments')).toBe(1);
  });

  it('[HLD-05] the proof of a beat has the time of the held snapshot, and the time of the beat when the read is new (valid, exceptional)', async () => {
    for (const [age, want] of [
      [40_000, SAMPLE_TIME - 40_000],
      [undefined, SAMPLE_TIME],
      [-5000, SAMPLE_TIME],
    ] as const) {
      const r = seeded();
      const { input } = withHeld(r, [ownClaim()], []);
      const heldAt = (): number | undefined => (age === undefined ? undefined : SAMPLE_TIME - age);
      const handle = startBeat({ ...input, tracker: Object.assign(input.tracker, { heldAt }) });
      await handle.beatNow()({});
      expect(handle.proof?.()?.at).toBe(want);
      handle.stop();
    }
  });
});
