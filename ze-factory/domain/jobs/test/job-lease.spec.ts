import { describe, expect, it } from '@rstest/core';
import { beatLease, releaseLease } from '../src/job-beat.ts';
import {
  LEASE_BEAT_MS,
  LEASE_MS,
  REF_WAIT_MS,
  STANDBY_CHECK_MS,
  VENDOR_LINE,
  counterpartOf,
  isLive,
  jobRef,
  leaseRecord,
  leasesOf,
  newestLease,
  slotMemory,
  takeDecision,
} from '../src/job-lease.ts';
import { takeLease } from '../src/job-take.ts';
import { jobLeaseLine, parseJobLease } from '@better-effect/zf-process-rules';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_SHA, SAMPLE_SWEEP_LOG, SAMPLE_TIME } from '@better-effect/zf-testkit';
import {
  inMinutes,
  jobNode,
  jobSlot,
  jobWorld,
  leaseComment,
  seedLease,
  value,
} from '../src/testkit/job-rig.ts';
import type { JobNode } from '../src/testkit/job-rig.ts';

const OTHER = 'octo/lap/lap-sweep';
const OTHER_WATCH = 'octo/lap/lap-watch';

function methods(node: JobNode, name: string): number {
  return node.world.tracker.calls.filter((call) => call.method === name).length;
}

function commentsOn(node: JobNode, issue = SAMPLE_SWEEP_LOG): number {
  return node.world.tracker.commentsOf(issue).length;
}

async function take(node: JobNode) {
  return value(
    takeLease(node.ports, { self: node.self, memory: node.memory, now: node.world.clock.now() }),
  );
}

async function beat(node: JobNode, force = false, run?: string) {
  return value(
    beatLease(node.ports, {
      self: node.self,
      memory: node.memory,
      now: node.world.clock.now(),
      force,
      run,
    }),
  );
}

async function release(node: JobNode) {
  return value(
    releaseLease(node.ports, { self: node.self, memory: node.memory, now: node.world.clock.now() }),
  );
}

function sweepNode(over: { readonly seed?: boolean } = {}): JobNode {
  const world = jobWorld();
  if (over.seed === true)
    world.tracker.addComment(
      SAMPLE_SWEEP_LOG,
      leaseComment({ id: 1, job: 'sweep', holder: OTHER, leaseUntil: inMinutes(-10) }),
    );
  return jobNode(world, jobSlot('sweep'));
}

describe('job-lease: unit tests generated from this BDD description: Feature: one machine at a time holds the lease of a job, through the ref claim/job-<name> and one JOB LEASE comment on the sweep log. Given machines that read one tracker, When a machine takes, beats, moves or releases a lease, Then at most one machine holds a job, a standby waits and prints once, a lease that cannot be read is never taken, and a lost or failed write leaves no ref and no comment of this machine', () => {
  it('[JLS-01] the lease line round trips, also for a model with a slash and a dot (valid)', () => {
    const line = jobLeaseLine({
      job: 'watch',
      holder: OTHER_WATCH,
      model: 'opencode-go/deepseek-v4.1-flash',
      vendor: 'deepseek',
      leaseUntil: inMinutes(30),
      run: 'octo/lap/lap-watch@20261218T100000Z',
    });
    expect(parseJobLease(line)).toStrictEqual({
      job: 'watch',
      holder: OTHER_WATCH,
      model: 'opencode-go/deepseek-v4.1-flash',
      vendor: 'deepseek',
      leaseUntil: inMinutes(30),
      run: 'octo/lap/lap-watch@20261218T100000Z',
    });
  });

  it('[JLS-02] newestLease orders by creation and id, skips another job and a forged lease, and keeps a beaten old one (valid)', () => {
    const now = SAMPLE_TIME;
    const old = isoOf(now - 8 * 86_400_000);
    const comments = [
      leaseComment({
        id: 5,
        job: 'sweep',
        holder: OTHER,
        leaseUntil: inMinutes(5),
        createdAt: old,
        updatedAt: isoOf(now - 60_000),
      }),
      leaseComment({
        id: 6,
        job: 'sweep',
        holder: 'octo/lap/lap-x',
        leaseUntil: inMinutes(5),
        createdAt: isoOf(now - 60_000),
      }),
      leaseComment({
        id: 7,
        job: 'sweep',
        holder: 'mallory/lap/lap-x',
        leaseUntil: inMinutes(99),
        author: 'octo',
      }),
      leaseComment({ id: 8, job: 'watch', holder: OTHER_WATCH, leaseUntil: inMinutes(5) }),
      leaseComment({
        id: 9,
        job: 'sweep',
        holder: OTHER,
        leaseUntil: inMinutes(1),
        createdAt: old,
        updatedAt: old,
      }),
    ];
    const leases = leasesOf(comments, SAMPLE_SWEEP_LOG, now);
    expect(leases.map((lease) => lease.id)).toStrictEqual([5, 6, 8]);
    expect(newestLease(leases, 'sweep')?.id).toBe(6);
    const same = leasesOf(
      [
        leaseComment({ id: 3, job: 'sweep', holder: OTHER, leaseUntil: inMinutes(5) }),
        leaseComment({ id: 4, job: 'sweep', holder: OTHER, leaseUntil: inMinutes(5) }),
      ],
      SAMPLE_SWEEP_LOG,
      now,
    );
    expect(newestLease(same, 'sweep')?.id).toBe(4);
  });

  it('[JLS-03] no lease: intent first, one ref, one comment, a read back, held with the comment id in the run (valid)', async () => {
    const node = sweepNode();
    let intent: number | null | undefined;
    node.world.tracker.before('createRef', () => {
      intent = node.cell.get().slots[0]?.run?.claimCommentId;
    });
    const state = await take(node);
    expect(state.kind).toBe('held');
    expect(intent).toBeNull();
    expect(node.world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
    const comments = node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG);
    expect(comments).toHaveLength(1);
    const run = node.cell.get().slots[0]?.run;
    expect(run?.state).toBe('job');
    expect(run?.claimCommentId).toBe(comments[0]?.id);
    expect(run?.claimRef).toBe(jobRef('sweep'));
    expect(node.log.said.some((line) => line.includes('holds the sweep lease'))).toBe(true);
  });

  it('[JLS-04] a beat edits the same comment: no new comment, the lease moves 30 minutes, run is the last pass (valid)', async () => {
    const node = sweepNode();
    await take(node);
    await node.world.clock.advance(LEASE_BEAT_MS);
    const run = 'octo/mbp/mbp-sweep@20261218T100400Z';
    const state = await beat(node, false, run);
    expect(state.kind).toBe('held');
    expect(commentsOn(node)).toBe(1);
    const body = node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.body ?? '';
    expect(body).toContain(`lease-until=${inMinutes(34)}`);
    expect(body).toContain(`run=${run}`);
    expect(methods(node, 'editComment')).toBe(1);
  });

  it('[JLS-05] the newest lease expired: delete the ref, wait 60 seconds, read again, then create, post and hold (valid)', async () => {
    const node = sweepNode({ seed: true });
    await value(node.world.tracker.createRef(jobRef('sweep'), SAMPLE_SHA));
    const first = await take(node);
    expect(first).toStrictEqual({ kind: 'standby', why: 'ref-busy' });
    expect(node.world.tracker.refs()).toStrictEqual([]);
    expect(slotMemory(node.memory, node.slot.slot).nextCheckAt).toBe(SAMPLE_TIME + REF_WAIT_MS);
    expect(commentsOn(node)).toBe(1);
    await node.world.clock.advance(REF_WAIT_MS);
    const second = await take(node);
    expect(second.kind).toBe('held');
    expect(node.world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
    expect(commentsOn(node)).toBe(2);
  });

  it('[JLS-06] releaseLease writes lease-until now, deletes the ref and clears the run (valid)', async () => {
    const node = sweepNode();
    await take(node);
    await node.world.clock.advance(60_000);
    expect(await release(node)).toBe('released');
    const body = node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.body ?? '';
    expect(body).toContain(`lease-until=${inMinutes(1)}`);
    expect(node.world.tracker.refs()).toStrictEqual([]);
    const slot = node.cell.get().slots[0];
    expect(slot?.run).toBeNull();
    expect(slot?.phase).toBe('free');
    expect(await release(node)).toBe('none');
  });

  it('[JLS-07] a restart finds the own live lease: no new comment, no createRef, one edit (valid)', async () => {
    const world = jobWorld();
    seedLease(world, {
      id: 1,
      job: 'sweep',
      holder: 'octo/mbp/mbp-sweep',
      leaseUntil: inMinutes(20),
    });
    await value(world.tracker.createRef(jobRef('sweep'), SAMPLE_SHA));
    const bare = jobSlot('sweep');
    const own = {
      slot: bare.slot,
      job: 'sweep' as const,
      agentId: bare.agentId,
      model: bare.model,
      vendor: bare.vendor,
    };
    const run = leaseRecord({
      self: own,
      issue: SAMPLE_SWEEP_LOG,
      leaseUntil: inMinutes(20),
      commentId: 1,
      now: SAMPLE_TIME,
    });
    const node = jobNode(world, { ...bare, run });
    const before = methods(node, 'createRef');
    const state = await take(node);
    expect(state.kind).toBe('held');
    expect(methods(node, 'postComment')).toBe(0);
    expect(methods(node, 'createRef')).toBe(before);
    expect(methods(node, 'editComment')).toBe(1);
    expect(node.cell.get().slots[0]?.run?.claimCommentId).toBe(1);
  });

  it('[JLS-08] the open log changed: one new comment on the new log, the old one ends now, the run moves (valid)', async () => {
    const node = sweepNode();
    await take(node);
    const old = node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.id ?? 0;
    node.world.openLog = { number: 901 };
    await node.world.clock.advance(LEASE_BEAT_MS);
    const state = await beat(node, true);
    expect(state.kind).toBe('held');
    expect(node.world.tracker.commentsOf(901)).toHaveLength(1);
    expect(node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.body).toContain(
      `lease-until=${inMinutes(4)}`,
    );
    const run = node.cell.get().slots[0]?.run;
    expect(run?.issue).toBe(901);
    expect(run?.claimCommentId).toBe(node.world.tracker.commentsOf(901)[0]?.id);
    expect(run?.claimCommentId).not.toBe(old);
  });

  it('[JLS-09] the own lease expired and the ref exists: delete and create at once (valid)', async () => {
    const world = jobWorld();
    seedLease(world, {
      id: 1,
      job: 'sweep',
      holder: 'octo/mbp/mbp-sweep',
      leaseUntil: inMinutes(-5),
    });
    await value(world.tracker.createRef(jobRef('sweep'), SAMPLE_SHA));
    const node = jobNode(world, jobSlot('sweep'));
    const state = await take(node);
    expect(state.kind).toBe('held');
    expect(methods(node, 'deleteRef')).toBe(1);
    expect(world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
  });

  it('[JLS-10] a live lease of another holder: no ref call and the standby line once over three checks (invalid)', async () => {
    const world = jobWorld();
    seedLease(world, {
      id: 1,
      job: 'sweep',
      holder: OTHER,
      vendor: 'gpt',
      leaseUntil: inMinutes(25),
    });
    const node = jobNode(world, jobSlot('sweep'));
    for (let check = 0; check < 3; check += 1) {
      expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'held' });
      expect(slotMemory(node.memory, node.slot.slot).nextCheckAt).toBe(
        world.clock.now() + STANDBY_CHECK_MS,
      );
      await world.clock.advance(1000);
    }
    expect(methods(node, 'createRef')).toBe(0);
    expect(methods(node, 'deleteRef')).toBe(0);
    expect(node.log.said.filter((line) => line.includes('runs on'))).toHaveLength(1);
    expect(node.cell.get().slots[0]?.run).toBeNull();
  });

  it('[JLS-11] a watch while a live sweep lease of another machine has the same vendor: standby vendor (invalid)', async () => {
    const world = jobWorld();
    seedLease(world, {
      id: 1,
      job: 'sweep',
      holder: OTHER,
      vendor: 'claude',
      leaseUntil: inMinutes(25),
    });
    const node = jobNode(world, jobSlot('watch'));
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'vendor' });
    expect(node.log.said.some((line) => line.includes(VENDOR_LINE))).toBe(true);
    expect(methods(node, 'createRef')).toBe(0);
  });

  it('[JLS-12] a sweep while a live watch lease of another machine has the same vendor: standby vendor (invalid)', async () => {
    const world = jobWorld();
    seedLease(world, {
      id: 1,
      job: 'watch',
      holder: OTHER_WATCH,
      vendor: 'claude',
      leaseUntil: inMinutes(25),
    });
    const node = jobNode(world, jobSlot('sweep'));
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'vendor' });
    expect(methods(node, 'createRef')).toBe(0);
    await world.clock.advance(STANDBY_CHECK_MS);
    seedLease(world, {
      id: 2,
      job: 'watch',
      holder: OTHER_WATCH,
      vendor: 'gpt',
      leaseUntil: inMinutes(25),
      createdAt: isoOf(SAMPLE_TIME + 1000),
    });
    expect((await take(node)).kind).toBe('held');
  });

  it('[JLS-13] no lease comment and the ref exists: no delete at the first check, the delete five minutes later (invalid)', async () => {
    const world = jobWorld();
    await value(world.tracker.createRef(jobRef('sweep'), SAMPLE_SHA));
    const node = jobNode(world, jobSlot('sweep'));
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'ref-busy' });
    expect(methods(node, 'deleteRef')).toBe(0);
    await world.clock.advance(STANDBY_CHECK_MS);
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'ref-busy' });
    expect(methods(node, 'deleteRef')).toBe(1);
    expect(world.tracker.refs()).toStrictEqual([]);
  });

  it('[JLS-14] a second 422 after the delete and the wait: standby and no comment (invalid)', async () => {
    const world = jobWorld();
    seedLease(world, {
      id: 1,
      job: 'sweep',
      holder: OTHER,
      vendor: 'gpt',
      leaseUntil: inMinutes(-5),
    });
    await value(world.tracker.createRef(jobRef('sweep'), SAMPLE_SHA));
    const node = jobNode(world, jobSlot('sweep'));
    await take(node);
    await value(world.tracker.createRef(jobRef('sweep'), SAMPLE_SHA));
    await world.clock.advance(REF_WAIT_MS);
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'ref-busy' });
    expect(methods(node, 'postComment')).toBe(0);
    expect(node.cell.get().slots[0]?.run).toBeNull();
  });

  it('[JLS-15] the read fails at a beat: no edit and unknown (exceptional)', async () => {
    const node = sweepNode();
    await take(node);
    await node.world.clock.advance(LEASE_BEAT_MS);
    node.world.tracker.failNext('comments', 'outage');
    expect(await beat(node)).toStrictEqual({ kind: 'unknown' });
    expect(methods(node, 'editComment')).toBe(0);
    expect(slotMemory(node.memory, node.slot.slot).unknownSince).toBe(node.world.clock.now());
  });

  it('[JLS-16] the newest lease is another holder at a beat: lost, no edit, the ref stays (exceptional)', async () => {
    const node = sweepNode();
    await take(node);
    await node.world.clock.advance(LEASE_BEAT_MS);
    seedLease(node.world, {
      id: 5000,
      job: 'sweep',
      holder: OTHER,
      vendor: 'gpt',
      leaseUntil: inMinutes(30, node.world.clock.now()),
      createdAt: isoOf(node.world.clock.now()),
    });
    const state = await beat(node, true);
    expect(state.kind).toBe('lost');
    expect(methods(node, 'editComment')).toBe(0);
    expect(node.world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
  });

  it('[JLS-17] the read back finds a newer live lease of another holder: own comment and ref are deleted (exceptional)', async () => {
    const node = sweepNode();
    node.world.tracker.before('comments', () => undefined);
    node.world.tracker.before('comments', () => {
      seedLease(node.world, {
        id: 5000,
        job: 'sweep',
        holder: OTHER,
        vendor: 'gpt',
        leaseUntil: inMinutes(30),
        createdAt: isoOf(SAMPLE_TIME + 1000),
      });
    });
    const state = await take(node);
    expect(state).toStrictEqual({ kind: 'standby', why: 'held' });
    expect(
      node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG).map((comment) => comment.id),
    ).toStrictEqual([5000]);
    expect(node.world.tracker.refs()).toStrictEqual([]);
    expect(node.cell.get().slots[0]?.run).toBeNull();
  });

  it('[JLS-18] a sweep and a watch of one vendor post in one second: the later one deletes its comment and its ref (exceptional)', async () => {
    const world = jobWorld();
    const sweep = jobNode(world, jobSlot('sweep', 'mbp'));
    const watch = jobNode(world, jobSlot('watch', 'lap'));
    world.tracker.before('comments', async () => {
      await take(sweep);
    });
    const state = await take(watch);
    expect(state).toStrictEqual({ kind: 'standby', why: 'vendor' });
    expect(world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
    expect(world.tracker.commentsOf(SAMPLE_SWEEP_LOG)).toHaveLength(1);
    expect(sweep.cell.get().slots[0]?.run?.state).toBe('job');
  });

  it('[JLS-19] the post fails with permission-denied: the own ref is deleted, standby, event lease-post-failed (exceptional)', async () => {
    const node = sweepNode();
    node.world.tracker.failNext('postComment', 'permission-denied');
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'failed' });
    expect(node.world.tracker.refs()).toStrictEqual([]);
    expect(node.log.events.map((event) => event.event)).toContain('lease-post-failed');
    expect(node.cell.get().slots[0]?.run).toBeNull();
  });

  it('[JLS-20] the post times out and landed: the read back takes its id and posts no second comment (exceptional)', async () => {
    const node = sweepNode();
    node.world.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    const state = await take(node);
    expect(state.kind).toBe('held');
    expect(methods(node, 'postComment')).toBe(1);
    expect(commentsOn(node)).toBe(1);
    expect(node.cell.get().slots[0]?.run?.claimCommentId).toBe(
      node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.id,
    );
  });

  it('[JLS-21] the sweep log does not load: no ref call, no comment, standby no-log (exceptional)', async () => {
    const node = sweepNode();
    node.world.openLog = undefined;
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'no-log' });
    expect(methods(node, 'createRef')).toBe(0);
    expect(methods(node, 'postComment')).toBe(0);
    node.world.openLog = { number: SAMPLE_SWEEP_LOG };
    node.world.tracker.failNext('comments', 'outage');
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'no-log' });
    expect(methods(node, 'createRef')).toBe(0);
  });

  it('[JLS-22] the release when the newest lease is another holder: no edit and no ref delete (exceptional)', async () => {
    const node = sweepNode();
    await take(node);
    await node.world.clock.advance(1000);
    seedLease(node.world, {
      id: 5000,
      job: 'sweep',
      holder: OTHER,
      vendor: 'gpt',
      leaseUntil: inMinutes(30),
      createdAt: isoOf(node.world.clock.now()),
    });
    expect(await release(node)).toBe('not-own');
    expect(methods(node, 'editComment')).toBe(0);
    expect(node.world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
  });

  it('[JLS-23] takeDecision picks adopt, held, vendor and create by the first true line (valid)', () => {
    const self = {
      slot: 'mbp-sweep',
      job: 'sweep' as const,
      agentId: 'octo/mbp/mbp-sweep',
      model: 'm',
      vendor: 'claude',
    };
    const lease = (id: number, holder: string, job: 'sweep' | 'watch', minutes: number) =>
      leaseComment({ id, job, holder, leaseUntil: inMinutes(minutes) });
    const decide = (comments: ReturnType<typeof lease>[]) =>
      takeDecision({
        leases: leasesOf(comments, SAMPLE_SWEEP_LOG, SAMPLE_TIME),
        self,
        now: SAMPLE_TIME,
        ownLeaseID: 1,
      }).kind;
    expect(decide([lease(1, self.agentId, 'sweep', 10)])).toBe('adopt');
    expect(decide([lease(1, OTHER, 'sweep', 10)])).toBe('standby');
    expect(decide([lease(1, OTHER_WATCH, 'watch', 10)])).toBe('standby');
    expect(decide([lease(1, OTHER, 'sweep', -10)])).toBe('create');
    expect(decide([])).toBe('create');
  });

  it('[JLS-50] the triage has no counterpart: a live sweep lease and a live watch lease of the same vendor never make it stand by, and its own lease is taken (valid, exceptional)', async () => {
    expect(counterpartOf('triage')).toBeUndefined();
    expect(counterpartOf('sweep')).toBe('watch');
    expect(counterpartOf('watch')).toBe('sweep');
    const world = jobWorld();
    seedLease(world, {
      id: 1,
      job: 'sweep',
      holder: OTHER,
      vendor: 'claude',
      leaseUntil: inMinutes(25),
    });
    seedLease(world, {
      id: 2,
      job: 'watch',
      holder: OTHER_WATCH,
      vendor: 'claude',
      leaseUntil: inMinutes(25),
    });
    const node = jobNode(world, jobSlot('triage'));
    expect(await take(node)).toMatchObject({ kind: 'held' });
    expect(world.tracker.refs()).toContain(jobRef('triage'));
  });

  it('[JLS-51] a live triage lease of another machine holds the triage: the slot stands by with the why held and creates no ref (invalid)', async () => {
    const world = jobWorld();
    seedLease(world, {
      id: 1,
      job: 'triage',
      holder: 'octo/lap/lap-triage',
      vendor: 'gpt',
      leaseUntil: inMinutes(25),
    });
    const node = jobNode(world, jobSlot('triage'));
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'held' });
    expect(methods(node, 'createRef')).toBe(0);
  });

  it('[JLS-40] a job lease of an outside login whose holder starts with that login does not hold the job (invalid)', async () => {
    const world = jobWorld();
    world.tracker.addComment(
      SAMPLE_SWEEP_LOG,
      leaseComment({
        id: 1,
        job: 'sweep',
        holder: 'mallory/lap/lap-sweep',
        leaseUntil: inMinutes(25),
        trusted: false,
      }),
    );
    const node = jobNode(world, jobSlot('sweep'));
    expect(
      leasesOf(world.tracker.commentsOf(SAMPLE_SWEEP_LOG), SAMPLE_SWEEP_LOG, SAMPLE_TIME),
    ).toStrictEqual([]);
    expect((await take(node)).kind).toBe('held');
  });

  it('[JLS-41] a job lease that nobody edited for 2 leases is not live (exceptional)', () => {
    const lease = (updatedAt: string) =>
      leasesOf(
        [
          leaseComment({
            id: 1,
            job: 'sweep',
            holder: OTHER,
            leaseUntil: '2099-01-01T00:00:00Z',
            createdAt: isoOf(SAMPLE_TIME - 3 * LEASE_MS),
            updatedAt,
          }),
        ],
        SAMPLE_SWEEP_LOG,
        SAMPLE_TIME,
      )[0];
    expect(isLive(lease(isoOf(SAMPLE_TIME - 2 * LEASE_MS + 1000)), SAMPLE_TIME)).toBe(true);
    expect(isLive(lease(isoOf(SAMPLE_TIME - 2 * LEASE_MS)), SAMPLE_TIME)).toBe(false);
    expect(isLive(lease(isoOf(SAMPLE_TIME - 3 * LEASE_MS)), SAMPLE_TIME)).toBe(false);
  });

  it('[JLS-42] a live lease with the own agent id and another comment id is held, not adopted, and warns once (invalid)', async () => {
    const node = sweepNode();
    seedLease(node.world, {
      id: 7,
      job: 'sweep',
      holder: node.self.agentId,
      leaseUntil: inMinutes(20),
    });
    const first = await take(node);
    expect(first).toStrictEqual({ kind: 'standby', why: 'held' });
    await node.world.clock.advance(STANDBY_CHECK_MS);
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'held' });
    expect(
      node.log.warnings.filter((line) => line.includes('choose another prefix')),
    ).toStrictEqual([`another runner works as ${node.self.agentId}; choose another prefix`]);
    expect(methods(node, 'postComment')).toBe(0);
    expect(methods(node, 'editComment')).toBe(0);
  });

  it('[JLS-43] a live lease with the own agent id and the own comment id of the state file is adopted (valid)', async () => {
    const node = sweepNode();
    seedLease(node.world, {
      id: 7,
      job: 'sweep',
      holder: node.self.agentId,
      leaseUntil: inMinutes(20),
    });
    await node.cell.update((current) => ({
      ...current,
      slots: current.slots.map((slot) => ({
        ...slot,
        run: leaseRecord({
          self: node.self,
          issue: SAMPLE_SWEEP_LOG,
          leaseUntil: inMinutes(20),
          commentId: 7,
          now: SAMPLE_TIME,
        }),
      })),
    }))({});
    expect((await take(node)).kind).toBe('held');
    expect(node.log.warnings).toStrictEqual([]);
    expect(methods(node, 'postComment')).toBe(0);
  });

  it('[JLS-44] a confirm read that fails undoes the lease and goes to standby failed (exceptional)', async () => {
    const node = sweepNode();
    node.world.tracker.before('postComment', () => {
      node.world.tracker.failNext('comments', 'outage');
    });
    expect(await take(node)).toStrictEqual({ kind: 'standby', why: 'failed' });
    expect(node.world.tracker.refs()).toStrictEqual([]);
    expect(commentsOn(node)).toBe(0);
    expect(node.cell.get().slots[0]?.run).toBeNull();
  });

  it('[JLS-52] the comment id is stored in the run record before the confirm read, so an abort there leaves a record that the next beat can keep (valid, exceptional)', async () => {
    const node = sweepNode();
    let stored: number | null | undefined;
    node.world.tracker.before('comments', () => undefined);
    node.world.tracker.before('comments', () => {
      stored = node.cell.get().slots[0]?.run?.claimCommentId;
    });
    expect((await take(node)).kind).toBe('held');
    expect(stored).toBe(node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.id);
  });

  it('[JLS-53] a live lease with the own agent id and the leaseUntil of the dropped record is adopted, with another id and another leaseUntil it is held (valid, invalid, exceptional)', async () => {
    const node = sweepNode();
    seedLease(node.world, {
      id: 8,
      job: 'sweep',
      holder: node.self.agentId,
      leaseUntil: inMinutes(20),
    });
    const takeWith = async (orphanUntil: string | undefined) =>
      value(
        takeLease(node.ports, {
          self: node.self,
          memory: node.memory,
          now: node.world.clock.now(),
          orphanUntil,
        }),
      );
    expect(await takeWith(inMinutes(19))).toStrictEqual({ kind: 'standby', why: 'held' });
    await node.world.clock.advance(STANDBY_CHECK_MS);
    expect((await takeWith(inMinutes(20))).kind).toBe('held');
    expect(methods(node, 'postComment')).toBe(0);
    expect(node.cell.get().slots[0]?.run?.claimCommentId).toBe(8);
  });

  it('[JLS-54] takeDecision adopts through the orphan leaseUntil only for the own holder (valid, invalid)', () => {
    const lease = (holder: string) => ({
      id: 3,
      issue: SAMPLE_SWEEP_LOG,
      createdAt: isoOf(SAMPLE_TIME),
      updatedAt: isoOf(SAMPLE_TIME),
      author: 'octo',
      job: 'sweep' as const,
      holder,
      model: 'm',
      vendor: 'claude',
      leaseUntil: inMinutes(20),
      run: undefined,
    });
    const self = sweepNode().self;
    const input = (holder: string) => ({
      leases: [lease(holder)],
      self,
      now: SAMPLE_TIME,
      ownLeaseID: undefined,
      orphanUntil: inMinutes(20),
    });
    expect(takeDecision(input(self.agentId)).kind).toBe('adopt');
    expect(takeDecision(input(OTHER)).kind).toBe('standby');
    expect(takeDecision({ ...input(self.agentId), orphanUntil: undefined }).kind).toBe('standby');
  });
});

describe('job lease transfer during a delayed release', () => {
  it('[JLS-57] a delayed release can delete a successor ref but its live comment still excludes another runner (exceptional)', async () => {
    const first = sweepNode();
    const { world } = first;
    const second = jobNode(world, jobSlot('sweep', 'lap'));
    expect((await take(first)).kind).toBe('held');
    world.tracker.before('deleteRef', async () => {
      expect(await take(second)).toStrictEqual({ kind: 'standby', why: 'ref-busy' });
      await world.clock.advance(REF_WAIT_MS);
      expect((await take(second)).kind).toBe('held');
      expect(world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
    });
    expect(await release(first)).toBe('released');
    const creates = world.tracker.calls.filter((call) => call.method === 'createRef');
    expect(creates.map((call) => call.args[1])).toStrictEqual([SAMPLE_SHA, SAMPLE_SHA, SAMPLE_SHA]);
    expect(world.tracker.refs()).toStrictEqual([]);
    const current = world.tracker.commentsOf(SAMPLE_SWEEP_LOG).at(-1);
    expect(current?.id).toBe(second.cell.get().slots[0]?.run?.claimCommentId);
    expect(parseJobLease(current?.body ?? '')?.holder).toBe(second.self.agentId);
    expect(await take(first)).toStrictEqual({ kind: 'standby', why: 'held' });
    expect((await beat(second, true)).kind).toBe('held');
    expect(world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
  });
});
