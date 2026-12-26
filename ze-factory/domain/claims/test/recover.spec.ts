import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { claimLine } from '@better-effect/zf-process-rules';
import { isoOf } from '@better-effect/zf-model';
import type {
  AgentStatus,
  DirectorState,
  RunRecord,
  SlotPhase,
  SlotRecord,
} from '@better-effect/zf-model';
import { keepsOnlyRef, recoverAll, recoverPlan, resolvePending } from '../src/recover.ts';
import type { RecoverAction, RecoverPorts } from '../src/recover.ts';
import type { Agent } from '@better-effect/zf-session-host-contract';
import type { Claimed } from '../src/claim-types.ts';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import { OTHER_AGENT, claimBody, comment, rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleIssue,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';

const ISSUE = 7;
const REF = 'claim/red-7';
const CLAIM_ID = 100;
const MIN = 60_000;
const LEASE = '2026-12-18T10:30:00Z';
const OTHER_RUN = `${OTHER_AGENT}@20261218T095900Z`;

interface Setup {
  readonly r: Rig;
  readonly ports: RecoverPorts;
  readonly cleared: string[];
  readonly continued: Claimed[];
}

function ownBody(leaseUntil = LEASE): string {
  return claimLine({
    stage: 'red',
    worker: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    leaseUntil,
    step: 'claim-an-item',
    head: undefined,
    run: SAMPLE_RUN,
  });
}

function slotOf(
  phase: SlotPhase,
  run: Partial<RunRecord> | null,
  patch: Partial<SlotRecord> = {},
): SlotRecord {
  return sampleSlot({
    phase,
    run:
      run === null
        ? null
        : sampleRun({
            issue: ISSUE,
            state: 'red',
            claimRef: REF,
            claimCommentId: CLAIM_ID,
            ...run,
          }),
    ...patch,
  });
}

async function setup(input: {
  readonly slot: SlotRecord;
  readonly comments?: readonly ReturnType<typeof comment>[];
  readonly refs?: readonly string[];
  readonly agent?: AgentStatus | undefined;
  readonly runFiles?: readonly string[];
  readonly state?: Partial<DirectorState>;
  readonly address?: string;
}): Promise<Setup> {
  const r = rig({
    state: sampleState({ slots: [input.slot], ...input.state }),
    issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })],
    comments: { [ISSUE]: input.comments ?? [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody())] },
    refs: input.refs ?? [REF],
  });
  const agents: readonly Agent[] =
    input.agent === undefined
      ? []
      : [
          {
            name: SAMPLE_SLOT,
            address: input.address ?? 't1',
            kind: 'claude',
            status: input.agent,
            turn: 0,
          },
        ];
  const core = fakeSessionHost({ agents });
  const cleared: string[] = [];
  const continued: Claimed[] = [];
  const ports: RecoverPorts = {
    ...r.ports,
    core,
    breakerMs: 5 * MIN,
    clear: (slot) =>
      op('fake-clear')(async () => {
        cleared.push(slot);
        return Promise.resolve('cleared');
      }),
    onContinue: (claimed) => {
      continued.push(claimed);
    },
  };
  const dir = input.slot.run?.runDir ?? '';
  const seeded = (input.runFiles ?? []).map(async (name) => r.ports.files.write(dir, name, '')({}));
  await Promise.all(seeded);
  return { r, ports, cleared, continued };
}

async function all(s: Setup): Promise<readonly RecoverAction[]> {
  const result = await recoverAll(s.ports, { now: s.r.clock.now() })({});
  return result.kind === 'ok' ? result.value : [];
}

async function resolve(s: Setup): Promise<RecoverAction | undefined> {
  const slot = s.r.cell.get().slots[0];
  if (slot === undefined) return undefined;
  const result = await resolvePending(s.ports, slot)({});
  return result.kind === 'ok' ? result.value : undefined;
}

function count(s: Setup, method: string): number {
  return s.r.tracker.calls.filter((call) => call.method === method).length;
}

describe('recover: unit tests generated from this BDD description: Given the state file of an earlier life of the agent-director, When recoverAll runs at the start, Then each recorded run continues, finishes or is dropped by the facts of the tracker and herdr-core, and an unclear read changes nothing', () => {
  it('[ADRC-01] a live recorded claim in phase ordered continues with one beat and no new claim marker', async () => {
    const s = await setup({ slot: slotOf('ordered', {}) });
    expect(await all(s)).toStrictEqual([{ kind: 'continue', slot: SAMPLE_SLOT, phase: 'ordered' }]);
    expect(count(s, 'editComment')).toBe(1);
    expect(count(s, 'postComment')).toBe(0);
    expect(s.continued.map((claimed) => claimed.runId)).toStrictEqual([SAMPLE_RUN]);
  });

  it('[ADRC-02] a lapsed lease with no newer claim gets a late beat, then continues', async () => {
    const s = await setup({
      slot: slotOf('claimed', { leaseUntil: '2026-12-18T09:00:00Z' }),
      comments: [
        comment(CLAIM_ID, isoOf(SAMPLE_TIME - 2 * 60 * MIN), ownBody('2026-12-18T09:00:00Z')),
      ],
    });
    expect(await all(s)).toStrictEqual([{ kind: 'continue', slot: SAMPLE_SLOT, phase: 'claimed' }]);
    expect(count(s, 'editComment')).toBe(1);
    expect(s.r.cell.get().slots[0]?.run?.leaseUntil).toBe(LEASE);
  });

  it('[ADRC-03] a running run whose agent is working continues', async () => {
    const s = await setup({ slot: slotOf('running', {}), agent: 'working' });
    expect(await all(s)).toStrictEqual([{ kind: 'continue', slot: SAMPLE_SLOT, phase: 'running' }]);
  });

  it('[ADRC-04] a run in phase finishing is finished again and gets one beat', async () => {
    const s = await setup({ slot: slotOf('finishing', {}), agent: 'idle' });
    expect(await all(s)).toStrictEqual([
      { kind: 'finish', slot: SAMPLE_SLOT, outcome: undefined, cause: 'resume' },
    ]);
    expect(count(s, 'editComment')).toBe(1);
  });

  it('[ADRC-05] a released marker of the run with no trace note finishes the run', async () => {
    const released = `RELEASED stage=red worker=${SAMPLE_AGENT} lease-until=none reason=done run=${SAMPLE_RUN}`;
    const s = await setup({
      slot: slotOf('running', {}),
      comments: [
        comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody()),
        comment(101, isoOf(SAMPLE_TIME + MIN), released),
      ],
      agent: 'idle',
    });
    expect(await all(s)).toStrictEqual([
      { kind: 'finish', slot: SAMPLE_SLOT, outcome: undefined, cause: 'already-closed' },
    ]);
    expect(count(s, 'editComment')).toBe(0);
  });

  it('[ADRC-06] a free slot whose session was used is cleared', async () => {
    const used = sampleSlot({ session: { ...sampleSlot().session, state: 'used' } });
    const s = await setup({ slot: used });
    expect(await all(s)).toStrictEqual([{ kind: 'clear', slot: SAMPLE_SLOT }]);
    expect(s.cleared).toStrictEqual([SAMPLE_SLOT]);
  });

  it('[ADRC-07] a running run started in another life of herdr-core is finished as failed with session-lost', async () => {
    const used = slotOf(
      'running',
      {},
      { session: { ...sampleSlot().session, state: 'used', startedIn: 'server-0' } },
    );
    const s = await setup({ slot: used, agent: 'idle' });
    expect(await all(s)).toStrictEqual([
      { kind: 'finish', slot: SAMPLE_SLOT, outcome: 'failed', cause: 'session-lost' },
    ]);
    expect(s.r.cell.get().slots[0]?.phase).toBe('finishing');
    expect(s.r.cell.get().slots[0]?.run?.outcome).toBe('failed');
    expect(s.r.cell.get().slots[0]?.run?.cause).toBe('session-lost');
  });

  it('[ADRC-08] a launched run with no agent in herdr-core is session-lost', async () => {
    const s = await setup({ slot: slotOf('launched', {}) });
    expect(await all(s)).toStrictEqual([
      { kind: 'finish', slot: SAMPLE_SLOT, outcome: 'failed', cause: 'session-lost' },
    ]);
  });

  it('[ADRC-09] a newest claim of another run finishes the run as ownership-lost with no write on the item', async () => {
    const other = comment(
      300,
      isoOf(SAMPLE_TIME + MIN),
      claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE }),
    );
    const s = await setup({
      slot: slotOf('running', {}),
      comments: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody()), other],
      agent: 'working',
    });
    expect(await all(s)).toStrictEqual([
      { kind: 'finish', slot: SAMPLE_SLOT, outcome: 'ownership-lost', cause: 'ownership-lost' },
    ]);
    expect(s.r.cell.get().slots[0]?.run?.outcome).toBe('ownership-lost');
    expect(count(s, 'editComment') + count(s, 'postComment') + count(s, 'deleteRef')).toBe(0);
  });

  it('[ADRC-10] a failed comment read waits and writes nothing', async () => {
    const s = await setup({ slot: slotOf('running', {}), agent: 'working' });
    s.r.tracker.failNext('comments', 'permission-denied');
    const before = s.r.cell.get();
    expect(await all(s)).toStrictEqual([
      { kind: 'wait', slot: SAMPLE_SLOT, why: 'markers unread' },
    ]);
    expect(s.r.cell.get()).toBe(before);
    expect(count(s, 'editComment')).toBe(0);
    expect(s.continued).toHaveLength(0);
  });

  it('[ADRC-11] a record with a ref, no comment id, ref-created and no marker deletes the own ref and drops', async () => {
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: isoOf(SAMPLE_TIME) }),
      comments: [],
      runFiles: ['ref-created'],
    });
    const actions = await all(s);
    expect(actions[0]?.kind).toBe('drop');
    expect(s.r.tracker.refs()).toStrictEqual([]);
    expect(s.r.cell.get().slots[0]?.run).toBeNull();
    expect(s.r.cell.get().slots[0]?.phase).toBe('free');
  });

  it('[ADRC-12] the same record without ref-created drops with no delete', async () => {
    const s = await setup({ slot: slotOf('free', { claimCommentId: null }), comments: [] });
    const actions = await all(s);
    expect(actions[0]?.kind).toBe('drop');
    expect(count(s, 'deleteRef')).toBe(0);
    expect(s.r.tracker.refs()).toStrictEqual([REF]);
    expect(s.r.cell.get().slots[0]?.run).toBeNull();
  });

  it('[ADRC-24] a dropped run whose record names a worktree keeps its run folder with the ended file, and one with no worktree loses the folder (exceptional)', async () => {
    const worktree = {
      path: '/work/wt',
      name: 'red-7',
      branch: 'issue-7',
      detached: false,
      scratch: false,
      madeByThisRun: true,
    };
    const held = await setup({
      slot: slotOf('free', { claimCommentId: null, worktree }),
      comments: [],
      runFiles: ['run-id'],
    });
    expect((await all(held))[0]?.kind).toBe('drop');
    const dir = held.r.cell.get().slots[0]?.run?.runDir ?? sampleRun().runDir;
    const text = await held.r.ports.files.read(dir, 'run-ended.json')({});
    expect(text.kind === 'ok' ? text.value?.split('\n')[0] : undefined).toBe(SAMPLE_RUN);
    const bare = await setup({
      slot: slotOf('free', { claimCommentId: null }),
      comments: [],
      runFiles: ['run-id'],
    });
    expect((await all(bare))[0]?.kind).toBe('drop');
    const gone = await bare.r.ports.files.exists(sampleRun().runDir, 'run-id')({});
    expect(gone.kind === 'ok' ? gone.value : undefined).toBe(false);
  });

  it('[ADRC-13] a record with no comment id whose marker is found by run id gets the id and continues', async () => {
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null }),
      comments: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody())],
    });
    expect(await all(s)).toStrictEqual([{ kind: 'continue', slot: SAMPLE_SLOT, phase: 'claimed' }]);
    expect(s.r.cell.get().slots[0]?.run?.claimCommentId).toBe(CLAIM_ID);
    expect(s.r.cell.get().slots[0]?.phase).toBe('claimed');
    expect(s.r.cell.get().counters.runs).toBe(1);
  });

  it('[ADRC-14] an idle agent of a used session of this life of herdr-core, or a result file with no agent, keeps a run alive', async () => {
    const used = slotOf(
      'running',
      {},
      { session: { ...sampleSlot().session, state: 'used', startedIn: 'server-1' } },
    );
    const a = await setup({ slot: used, agent: 'idle' });
    expect((await all(a))[0]?.kind).toBe('continue');
    const b = await setup({ slot: slotOf('running', {}), runFiles: ['result.json'] });
    expect((await all(b))[0]?.kind).toBe('continue');
  });

  it('[AD-HRC-91] an idle agent of a used session of this life that sits at another address than the recorded terminal does not keep the run alive: session-lost (invalid)', async () => {
    const used = slotOf(
      'running',
      {},
      { session: { ...sampleSlot().session, state: 'used', startedIn: 'server-1' } },
    );
    const moved = await setup({ slot: used, agent: 'idle', address: 't9' });
    expect(await all(moved)).toStrictEqual([
      { kind: 'finish', slot: SAMPLE_SLOT, outcome: 'failed', cause: 'session-lost' },
    ]);
    const same = await setup({ slot: used, agent: 'idle', address: 't1' });
    expect((await all(same))[0]?.kind).toBe('continue');
  });

  it('[ADRC-15] a late beat that finds the claim lost finishes the run as ownership-lost', async () => {
    const s = await setup({ slot: slotOf('ordered', {}) });
    s.r.tracker.before('comments', () => undefined);
    s.r.tracker.before('comments', () => {
      s.r.tracker.addComment(
        ISSUE,
        comment(
          301,
          isoOf(SAMPLE_TIME + MIN),
          claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE }),
        ),
      );
    });
    expect(await all(s)).toStrictEqual([
      { kind: 'finish', slot: SAMPLE_SLOT, outcome: 'ownership-lost', cause: 'ownership-lost' },
    ]);
    expect(count(s, 'editComment')).toBe(0);
  });

  it('[ADRC-16] a late beat with an unknown ownership waits', async () => {
    const s = await setup({ slot: slotOf('ordered', {}) });
    s.r.tracker.before('comments', () => undefined);
    s.r.tracker.before('comments', () => {
      s.r.tracker.failNext('comments', 'outage');
    });
    expect(await all(s)).toStrictEqual([
      { kind: 'wait', slot: SAMPLE_SLOT, why: 'ownership unknown' },
    ]);
  });

  it('[ADRC-17] resolvePending drops a record with no marker and keeps the ref when no ref-created file is there', async () => {
    const s = await setup({ slot: slotOf('free', { claimCommentId: null }), comments: [] });
    const slot = s.r.cell.get().slots[0] ?? sampleSlot();
    const done = await resolvePending(s.ports, slot)({});
    expect(done.kind === 'ok' ? done.value.kind : '').toBe('drop');
    expect(count(s, 'deleteRef')).toBe(0);
  });

  it('[ADRC-18] resolvePending with ref-created and no marker deletes the own ref', async () => {
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: isoOf(SAMPLE_TIME) }),
      comments: [],
      runFiles: ['ref-created'],
    });
    const slot = s.r.cell.get().slots[0] ?? sampleSlot();
    await resolvePending(s.ports, slot)({});
    expect(s.r.tracker.refs()).toStrictEqual([]);
    expect(s.r.cell.get().slots[0]?.run).toBeNull();
  });

  it('[ADRC-19] resolvePending of a slot with no run waits', async () => {
    const s = await setup({ slot: sampleSlot() });
    const done = await resolvePending(s.ports, sampleSlot())({});
    expect(done).toStrictEqual({
      kind: 'ok',
      value: { kind: 'wait', slot: SAMPLE_SLOT, why: 'no run' },
    });
  });

  it('[ADRC-20] a newer claim of the same state after the run start leaves the ref when the record is dropped', async () => {
    const newer = comment(
      310,
      isoOf(SAMPLE_TIME + MIN),
      claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE }),
    );
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: isoOf(SAMPLE_TIME) }),
      comments: [newer],
      runFiles: ['ref-created'],
    });
    await all(s);
    expect(count(s, 'deleteRef')).toBe(0);
    expect(s.r.cell.get().slots[0]?.run).toBeNull();
  });

  it('[ADRC-21] a recorded claim whose marker is gone is finished as ownership-lost', async () => {
    const s = await setup({ slot: slotOf('running', {}), comments: [], agent: 'working' });
    expect((await all(s))[0]).toStrictEqual({
      kind: 'finish',
      slot: SAMPLE_SLOT,
      outcome: 'ownership-lost',
      cause: 'ownership-lost',
    });
  });

  it('[ADRC-22] [regression] the trace marker of the run gives its outcome to the finish', () => {
    const slot = slotOf('running', {});
    const run = slot.run ?? sampleRun();
    const trace = `TRACE worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} run=${SAMPLE_RUN} outcome=completed off-path=0 tokens=1 cost=0\nread: x`;
    const markers = [
      {
        kind: 'trace' as const,
        worker: SAMPLE_AGENT,
        model: SAMPLE_MODEL,
        run: SAMPLE_RUN,
        outcome: 'completed' as const,
        offPath: 0,
        tokens: 1,
        cost: 0,
        id: 5,
        createdAt: isoOf(SAMPLE_TIME),
      },
    ];
    const { action } = recoverPlan(slot, run, {
      markers,
      readFailed: false,
      agent: undefined,
      coreId: 'server-1',
      resultExists: false,
      refCreated: false,
      now: SAMPLE_TIME,
    });
    expect(trace.startsWith('TRACE')).toBe(true);
    expect(action).toStrictEqual({
      kind: 'finish',
      slot: SAMPLE_SLOT,
      outcome: 'completed',
      cause: 'already-closed',
    });
  });

  it('[ADRC-23] a job slot is left to its own owner', async () => {
    const job = sampleSlot({ role: 'sweep', phase: 'running', run: sampleRun({ state: 'job' }) });
    const s = await setup({ slot: job });
    expect(await all(s)).toStrictEqual([]);
  });

  it('[ADRC-25] a pending claim whose markers stay unread past the lease is dropped with no tracker write (exceptional)', async () => {
    const lapsed = isoOf(SAMPLE_TIME - 31 * MIN);
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: lapsed }),
      comments: [],
      runFiles: ['ref-created'],
    });
    s.r.tracker.failNext('comments', 'permission-denied');
    const action = await resolve(s);
    expect(action).toStrictEqual({
      kind: 'drop',
      slot: SAMPLE_SLOT,
      why: 'markers unread past the lease',
    });
    expect(s.r.cell.get().slots[0]?.run).toBeNull();
    expect(count(s, 'deleteRef') + count(s, 'editComment') + count(s, 'postComment')).toBe(0);
  });

  it('[ADRC-26] a pending claim with unread markers inside the lease waits (valid)', async () => {
    const fresh = isoOf(SAMPLE_TIME - 29 * MIN);
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: fresh }),
      comments: [],
    });
    s.r.tracker.failNext('comments', 'permission-denied');
    expect(await resolve(s)).toStrictEqual({
      kind: 'wait',
      slot: SAMPLE_SLOT,
      why: 'markers unread',
    });
    expect(s.r.cell.get().slots[0]?.run).not.toBeNull();
  });

  it('[ADRC-27] an own ref whose delete fails keeps the run record and its folder, and the next pass deletes the ref and drops the record (exceptional)', async () => {
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: isoOf(SAMPLE_TIME) }),
      comments: [],
      runFiles: ['ref-created'],
    });
    const kept = { kind: 'wait', slot: SAMPLE_SLOT, why: 'the own claim ref is not deleted yet' };
    s.r.tracker.failNext('deleteRef', 'permission-denied');
    expect(await all(s)).toStrictEqual([kept]);
    s.r.tracker.failNext('deleteRef', 'permission-denied');
    expect(await resolve(s)).toStrictEqual(kept);
    expect(s.r.tracker.refs()).toStrictEqual([REF]);
    expect(s.r.cell.get().slots[0]?.run?.claimRef).toBe(REF);
    const folder = await s.ports.files.exists(sampleRun().runDir, 'ref-created')({});
    expect(folder.kind === 'ok' ? folder.value : undefined).toBe(true);
    expect(s.r.log.events.map((each) => each.event)).toStrictEqual([
      'claim-ref-kept',
      'run-recovered',
    ]);
    expect(keepsOnlyRef(s.r.cell.get().slots[0]?.run ?? null)).toBe(true);
    expect((await resolve(s))?.kind).toBe('drop');
    expect(s.r.tracker.refs()).toStrictEqual([]);
    expect(s.r.cell.get().slots[0]?.run).toBeNull();
  });

  it('[ADRC-28] a kept record whose ref another run took in the meantime is dropped with no delete (exceptional)', async () => {
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: isoOf(SAMPLE_TIME) }),
      comments: [],
      runFiles: ['ref-created'],
    });
    s.r.tracker.failNext('deleteRef', 'permission-denied');
    expect((await resolve(s))?.kind).toBe('wait');
    const body = claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE });
    s.r.tracker.addComment(ISSUE, comment(310, isoOf(SAMPLE_TIME + MIN), body));
    expect((await resolve(s))?.kind).toBe('drop');
    expect(count(s, 'deleteRef')).toBe(1);
    expect(s.r.tracker.refs()).toStrictEqual([REF]);
  });

  it('[ADRC-29] an outage longer than the lease keeps a record whose ref was created, and the ref goes when the tracker answers again (exceptional)', async () => {
    const lapsed = isoOf(SAMPLE_TIME - 31 * MIN);
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: lapsed }),
      comments: [],
      runFiles: ['ref-created'],
    });
    for (let n = 0; n < 20; n += 1) s.r.tracker.failNext('comments', 'outage');
    expect((await resolve(s))?.kind).toBe('wait');
    expect(keepsOnlyRef(s.r.cell.get().slots[0]?.run ?? null)).toBe(true);
    expect(count(s, 'deleteRef')).toBe(0);
    const next = await setup({
      slot: s.r.cell.get().slots[0] ?? sampleSlot(),
      comments: [],
      runFiles: ['ref-created'],
    });
    expect((await resolve(next))?.kind).toBe('drop');
    expect(next.r.tracker.refs()).toStrictEqual([]);
  });

  it('[ADRC-30] [regression] an outage longer than the lease drops a record that never created a ref, as before (invalid)', async () => {
    const lapsed = isoOf(SAMPLE_TIME - 31 * MIN);
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, phaseAt: lapsed }),
      comments: [],
    });
    for (let n = 0; n < 20; n += 1) s.r.tracker.failNext('comments', 'outage');
    expect((await resolve(s))?.kind).toBe('drop');
    expect(s.r.cell.get().slots[0]?.run).toBeNull();
  });

  it('[ADRC-31] a kept record whose own marker is found after all continues as a normal claim, with no kept mark (exceptional)', async () => {
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, cause: 'claim-ref-kept' }),
      comments: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody())],
      runFiles: ['ref-created'],
    });
    expect((await resolve(s))?.kind).toBe('continue');
    expect(s.r.cell.get().slots[0]?.run?.cause).toBeNull();
    expect(keepsOnlyRef(s.r.cell.get().slots[0]?.run ?? null)).toBe(false);
  });

  it('[ADRC-32] a kept run with an older own marker yields to the newer claimant: the record is dropped with no delete (exceptional)', async () => {
    const newer = claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE });
    const s = await setup({
      slot: slotOf('free', { claimCommentId: null, cause: 'claim-ref-kept' }),
      comments: [
        comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody()),
        comment(310, isoOf(SAMPLE_TIME + MIN), newer),
      ],
      runFiles: ['ref-created'],
    });
    expect((await resolve(s))?.kind).toBe('drop');
    expect(s.r.cell.get().slots[0]?.run).toBeNull();
    expect(count(s, 'deleteRef')).toBe(0);
    expect(s.r.tracker.refs()).toStrictEqual([REF]);
  });
});

describe('the shared view of the recovery: unit tests generated from this BDD description: Given a tracker port with a shared view that answers from the snapshot of the held items taken just before the recovery, When recoverAll reads the markers of a recorded run, Then it reads them through the shared view, and the late beat and a port with no view keep their reads', () => {
  it('[SHR-14] the markers of a recorded run come from the shared view (valid)', async () => {
    const s = await setup({ slot: slotOf('ordered', {}) });
    let viewReads = 0;
    const shared = {
      ...s.r.tracker,
      comments: (n: number, since?: string) => {
        viewReads += 1;
        return s.r.tracker.comments(n, since);
      },
    };
    const tracker = { ...s.r.tracker, shared };
    const ports: RecoverPorts = { ...s.ports, tracker };
    const result = await recoverAll(ports, { now: s.r.clock.now() })({});
    expect(result.kind === 'ok' ? result.value : []).toStrictEqual([
      { kind: 'continue', slot: SAMPLE_SLOT, phase: 'ordered' },
    ]);
    expect(viewReads).toBe(1);
  });

  it('[SHR-15] a shared view that lacks a method leaves the read on the port (invalid)', async () => {
    const s = await setup({ slot: slotOf('ordered', {}) });
    const tracker = { ...s.r.tracker, shared: {} };
    const ports: RecoverPorts = { ...s.ports, tracker };
    const result = await recoverAll(ports, { now: s.r.clock.now() })({});
    expect(result.kind).toBe('ok');
    expect(count(s, 'comments')).toBeGreaterThanOrEqual(1);
  });

  it('[SHR-16] a failed read of the shared view changes nothing (exceptional)', async () => {
    const s = await setup({ slot: slotOf('ordered', {}) });
    s.r.tracker.failNext('comments', 'outage');
    s.r.tracker.failNext('comments', 'outage');
    s.r.tracker.failNext('comments', 'outage');
    const shared = { ...s.r.tracker };
    const tracker = { ...s.r.tracker, shared };
    const ports: RecoverPorts = { ...s.ports, tracker };
    const result = await recoverAll(ports, { now: s.r.clock.now() })({});
    expect(result.kind).toBe('ok');
    expect(count(s, 'postComment')).toBe(0);
  });
});
