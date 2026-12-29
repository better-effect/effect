import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { jobRef, leaseSelfOf } from '../src/job-lease.ts';
import { endPass } from '../src/job-pass.ts';
import { takeLease } from '../src/job-take.ts';
import { seamRig } from './support/seam-rig.ts';
import { dueJobs, jobIntervals, jobMemory, tickJobs } from '../src/jobs.ts';
import { passLimitMs } from '../src/job-kit.ts';
import { NO_LIMIT, isoOf } from '@better-effect/zf-model';
import type { DirectorState, JobName, SlotRecord } from '@better-effect/zf-model';
import {
  sampleIssue,
  sampleSlot,
  sampleState,
  SAMPLE_SHA,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { boardIssue } from '../src/testkit/job-board.ts';
import { inMinutes, jobNode, jobSlot, jobWorld, seedLease, value } from '../src/testkit/job-rig.ts';
import type { JobNode, JobWorld } from '../src/testkit/job-rig.ts';
import { SAMPLE_JOBS } from '../src/testkit/job-plugins.ts';
import { resultText, simRig } from '../src/testkit/job-sim.ts';
import type { SimRig } from '../src/testkit/job-sim.ts';

const MINUTE = 60_000;
const TAKES = { intake: { runnerTakes: true, skipIdlePass: true } };
const TICK = 15_000;

async function tick(rig: SimRig, retiring: readonly string[] = []): Promise<void> {
  await value(tickJobs(rig.ports, { memory: rig.memory, retiring: new Set(retiring) }));
}

async function runFor(world: JobWorld, rigs: readonly SimRig[], ms: number): Promise<void> {
  for (let spent = 0; spent < ms; spent += TICK) {
    for (const rig of rigs) await tick(rig);
    await world.clock.advance(TICK);
  }
}

function one(job: JobName, over: { passMs?: number } = {}) {
  const world = jobWorld();
  const node = jobNode(world, jobSlot(job));
  return { world, node, rig: simRig(node, over) };
}

function eventsOf(node: JobNode, name: string) {
  return node.log.events.filter((event) => event.event === name);
}

function slotOf(node: JobNode) {
  const found = node.cell.get().slots[0];
  if (found === undefined) return panic(new Error('no slot'));
  return found;
}

function calls(node: JobNode, method: string): number {
  return node.world.tracker.calls.filter((call) => call.method === method).length;
}

const LIMITS_TEXT = [
  '- `sweep`: The sweep runs every 5 minutes.',
  '- `watch`: The watch runs every 15 minutes. The sweep note must be younger than 20 minutes.',
].join('\n');

describe('jobs: unit tests generated from this BDD description: Feature: the agent-director runs each single-job slot on its schedule, one pass at a time, in a cleared session. Given job slots, one tracker and a fake clock, When the ticks run, Then a held lease starts a pass at the due time, a pass in progress skips the firing, each pass ends in a result and a clear, a bad result gets one repair round with a problems file before the pass fails, a triage pass with no model work left after the runner take ends with no send, a lost or unreadable lease stops the pass, and no job slot means no call at all', () => {
  it('[JOB-01] --jobs sweep and no lease: one ref, one lease comment and one pass in the same tick (valid)', async () => {
    const { node, rig } = one('sweep');
    await tick(rig);
    expect(node.world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
    expect(node.world.tracker.commentsOf(900)).toHaveLength(1);
    expect(rig.sim.sends).toHaveLength(1);
    expect(rig.sim.sends[0]?.line).toContain('Job order octo/mbp/mbp-sweep@');
    expect(rig.sim.sends[0]?.line).toContain('run a sweep');
    expect(slotOf(node).phase).toBe('running');
    expect(slotOf(node).nextPickAt).toBe(inMinutes(5));
  });

  it('[JOB-02] a pass of 7 minutes for a 5 minute job: the firing is skipped and the next pass starts after the clear (valid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 7 * MINUTE });
    await runFor(world, [rig], 5 * MINUTE + TICK);
    expect(rig.sim.sends).toHaveLength(1);
    await runFor(world, [rig], 3 * MINUTE);
    expect(rig.sim.sends).toHaveLength(2);
    expect(eventsOf(node, 'pass-ended')).toHaveLength(1);
  });

  it('[JOB-03] after each pass clear gets the proof and herdr-core gets no terminal open (valid)', async () => {
    const { world, rig } = one('sweep', { passMs: 2 * MINUTE });
    await runFor(world, [rig], 12 * MINUTE);
    expect(rig.sim.clears.length).toBeGreaterThanOrEqual(2);
    expect(rig.sim.clears[0]?.proofText).toContain('Job order octo/mbp/mbp-sweep@');
    const methods = rig.sim.core.calls.map((call) => call.method);
    expect(methods).not.toContain('createWorkspace');
    expect(methods).not.toContain('closeWorkspace');
  });

  it('[JOB-04] dueJobs holds a slot only when every condition holds (valid)', () => {
    const now = SAMPLE_TIME;
    const base = jobSlot('sweep');
    const lease = (patch: Partial<SlotRecord> = {}): SlotRecord => ({
      ...base,
      run: leaseRun(now, 10),
      ...patch,
    });
    const stateOf = (slot: SlotRecord, hold: DirectorState['hold'] = null) =>
      sampleState({ slots: [slot], hold });
    expect(dueJobs(stateOf(lease()), now, new Set())).toStrictEqual(['mbp-sweep']);
    expect(dueJobs(stateOf(lease({ run: null })), now, new Set())).toStrictEqual([]);
    expect(dueJobs(stateOf(lease({ run: leaseRun(now, -1) })), now, new Set())).toStrictEqual([]);
    expect(dueJobs(stateOf(lease()), now, new Set(['mbp-sweep']))).toStrictEqual([]);
    expect(dueJobs(stateOf(lease({ phase: 'running' })), now, new Set())).toStrictEqual([]);
    expect(
      dueJobs(stateOf(lease({ session: { ...base.session, state: 'used' } })), now, new Set()),
    ).toStrictEqual([]);
    expect(
      dueJobs(stateOf(lease({ nextPickAt: inMinutes(3, now) })), now, new Set()),
    ).toStrictEqual([]);
    expect(
      dueJobs(stateOf(lease(), { at: isoOf(now), by: 'sigint' }), now, new Set()),
    ).toStrictEqual([]);
    expect(dueJobs(stateOf(sampleSlot({ run: leaseRun(now, 10) })), now, new Set())).toStrictEqual(
      [],
    );
  });

  it('[JOB-05] jobIntervals reads minutes, takes the fallback for a missing key and reads hours as hours (valid)', () => {
    const read = jobIntervals(LIMITS_TEXT, SAMPLE_JOBS);
    expect(read.minutes).toStrictEqual({ sweep: 5, watch: 15, polish: 360, heal: 60, triage: 10 });
    expect(read.missing).toStrictEqual(['polish', 'heal', 'triage']);
    const hours = jobIntervals('- `heal`: The heal runs every 6 hours.', SAMPLE_JOBS);
    expect(hours.minutes['heal']).toBe(360);
    expect(jobIntervals('- `heal`: The heal runs often.', SAMPLE_JOBS).missing).toContain('heal');
    expect(jobIntervals('- `heal`: every 0 minutes.', SAMPLE_JOBS).minutes['heal']).toBe(60);
  });

  it('[JOB-40] the triage line of the limits file gives its minutes, a line that names no number or a number of 0 falls back to 10, and a line of 2 hours reads as 120 (valid, invalid, exceptional)', () => {
    const line = '- `triage`: The triage runs every 10 minutes.';
    expect(jobIntervals(line, SAMPLE_JOBS).minutes['triage']).toBe(10);
    expect(jobIntervals(line, SAMPLE_JOBS).missing).not.toContain('triage');
    expect(jobIntervals('- `triage`: The triage runs often.', SAMPLE_JOBS).minutes['triage']).toBe(
      10,
    );
    expect(jobIntervals('- `triage`: every 0 minutes.', SAMPLE_JOBS).minutes['triage']).toBe(10);
    expect(jobIntervals('- `triage`: every 2 hours.', SAMPLE_JOBS).minutes['triage']).toBe(120);
    expect(jobIntervals('', SAMPLE_JOBS).missing).toContain('triage');
  });

  it('[JOB-06] passLimitMs is three intervals and at least 30 minutes (valid)', () => {
    expect([5, 15, 60, 360].map((minutes) => passLimitMs(minutes) / MINUTE)).toStrictEqual([
      30, 45, 180, 1080,
    ]);
  });

  it('[JOB-07] a completed result is recorded with its outcome, minutes, usage and note and resets failedInRow (valid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 2 * MINUTE });
    await runFor(world, [rig], 3 * MINUTE);
    const ended = eventsOf(node, 'pass-ended')[0];
    expect(ended?.detail?.['outcome']).toBe('completed');
    expect(ended?.detail?.['minutes']).toBe(2);
    expect(ended?.detail?.['usage']).toStrictEqual({
      tokens: 10,
      tokensIn: 4,
      tokensCached: 5,
      tokensOut: 1,
      cost: 0,
      price: 'sim',
      usage: 'reported',
    });
    expect(ended?.detail?.['note']).toBe('none');
    expect(slotOf(node).failedInRow).toBe(0);
    expect(slotOf(node).runsDone).toBe(1);
  });

  it('[JOB-08] no job slot: no tracker call, no herdr-core call and no send (valid)', async () => {
    const world = jobWorld();
    const node = jobNode(world, sampleSlot());
    const rig = simRig(node);
    await tick(rig);
    expect(world.tracker.calls).toHaveLength(0);
    expect(rig.sim.core.calls).toHaveLength(0);
    expect(rig.sim.sends).toHaveLength(0);
    expect(world.tracker.refs()).toStrictEqual([]);
  });

  it('[JOB-09] two machines on one tracker for 3 hours: never two passes, and a takeover within 31 minutes (valid)', async () => {
    const world = jobWorld();
    const a = jobNode(world, jobSlot('sweep', 'mbp'));
    const b = jobNode(world, jobSlot('sweep', 'lap'));
    const rigA = simRig(a, { passMs: 2 * MINUTE });
    const rigB = simRig(b, { passMs: 2 * MINUTE });
    let stopped = false;
    let lastBeatA = 0;
    let firstB = Number.POSITIVE_INFINITY;
    for (let at = 0; at < 3 * 60 * MINUTE; at += TICK) {
      if (at === 60 * MINUTE) stopped = true;
      if (!stopped) {
        await tick(rigA);
        lastBeatA = world.clock.now();
      }
      await tick(rigB);
      const running = [stopped ? [] : [slotOf(a)], [slotOf(b)]]
        .flat()
        .filter((slot) => slot.phase !== 'free');
      expect(running.length).toBeLessThanOrEqual(1);
      if (stopped && firstB === Number.POSITIVE_INFINITY && rigB.sim.sends.length > 0) {
        firstB = world.clock.now();
      }
      await world.clock.advance(TICK);
    }
    expect(rigA.sim.sends.length).toBeGreaterThan(5);
    expect(rigB.sim.sends.length).toBeGreaterThan(0);
    expect(firstB - lastBeatA).toBeLessThanOrEqual(30 * MINUTE + 60_000 + TICK + TICK);
  });

  it('[JOB-10] a firing during a pass gives exactly one pass after the end, not two (invalid)', async () => {
    const { world, rig } = one('sweep', { passMs: 7 * MINUTE });
    await runFor(world, [rig], 7 * MINUTE + 30_000);
    expect(rig.sim.sends).toHaveLength(2);
  });

  it('[JOB-11] a result with another run id gets one repair round with a problems file and one event, and no pass-ended yet (invalid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 60 * MINUTE });
    await runFor(world, [rig], 30_000);
    const folder = slotOf(node).run?.runDir ?? '';
    await value(node.files.runs.write(folder, 'result.json', resultText('other')));
    rig.sim.view = { kind: 'turn-ended' };
    await tick(rig);
    expect(eventsOf(node, 'pass-ended')).toHaveLength(0);
    expect(rig.sim.nudges).toHaveLength(1);
    expect(rig.sim.nudges[0]?.problemsFile).toBe(`${folder}/result-problems.md`);
    const problems = node.files.runFiles()[`${folder}/result-problems.md`] ?? '';
    expect(problems).toContain('- runId');
    expect(problems).toContain('exactly these five keys');
    expect(eventsOf(node, 'job-result-invalid')[0]?.detail).toStrictEqual({ problems: ['runId'] });
  });

  it('[JOB-49] the same bad result at the next turn end ends the pass as failed bad-result with no second follow-up (invalid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 60 * MINUTE });
    await runFor(world, [rig], 30_000);
    const folder = slotOf(node).run?.runDir ?? '';
    await value(node.files.runs.write(folder, 'result.json', resultText('other')));
    rig.sim.view = { kind: 'turn-ended' };
    await tick(rig);
    await tick(rig);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('bad-result');
    expect(rig.sim.nudges).toHaveLength(1);
    expect(slotOf(node).failedInRow).toBe(1);
  });

  it('[JOB-30] a failed pass with a director-side, a transient or a stop cause does not count toward the three that trip a slot, and a model-side cause counts (valid, invalid)', async () => {
    const causes = [
      ['session-not-ready', 0],
      ['prompt-not-delivered', 0],
      ['session-lost', 0],
      ['lease-lost', 0],
      ['lease-unknown', 0],
      ['stopped', 0],
      ['retired', 0],
      ['no-result', 1],
      ['bad-result', 1],
      ['pass-too-long', 1],
      ['stuck', 1],
    ] as const;
    for (const [cause, counted] of causes) {
      const { world, node, rig } = one('sweep', { passMs: 60 * MINUTE });
      await runFor(world, [rig], 30_000);
      await value(
        endPass(rig.ports, {
          slot: slotOf(node).slot,
          memory: rig.memory,
          outcome: 'failed',
          cause,
          summary: '',
          note: '',
        }),
      );
      expect([cause, slotOf(node).failedInRow]).toStrictEqual([cause, counted]);
    }
  });

  it('[JOB-12] a hold and a free slot: no pass starts and the lease is released (invalid)', async () => {
    const { world, node, rig } = one('sweep');
    await value(
      takeLease(rig.ports, {
        self: leaseSelfOf(node.slot) ?? failSelf(),
        memory: rig.memory.lease,
        now: world.clock.now(),
      }),
    );
    await value(
      node.cell.update((state) => ({
        ...state,
        hold: { at: isoOf(world.clock.now()), by: 'sigint' },
      })),
    );
    await tick(rig);
    expect(rig.sim.sends).toHaveLength(0);
    expect(slotOf(node).run).toBeNull();
    expect(world.tracker.refs()).toStrictEqual([]);
    expect(world.tracker.commentsOf(900)[0]?.body).toContain(
      `lease-until=${isoOf(world.clock.now()).replace(/\.\d{3}Z$/u, 'Z')}`,
    );
  });

  it('[JOB-13] a session that is used or needs a person is not due (invalid)', async () => {
    const { world, node, rig } = one('sweep');
    await tick(rig);
    await value(
      node.cell.update((state) => ({
        ...state,
        slots: state.slots.map((slot) => ({
          ...slot,
          phase: 'free' as const,
          session: { ...slot.session, state: 'needs-person' as const },
        })),
      })),
    );
    await world.clock.advance(10 * MINUTE);
    await tick(rig);
    expect(rig.sim.sends).toHaveLength(1);
    expect(slotOf(node).run).toBeNull();
    expect(world.tracker.refs()).toStrictEqual([]);
  });

  it('[JOB-14] a retiring job with a running pass starts no new pass and releases the lease after the end (invalid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 2 * MINUTE });
    await tick(rig);
    await world.clock.advance(MINUTE);
    await tick(rig, ['mbp-sweep']);
    expect(slotOf(node).run?.state).toBe('job');
    await world.clock.advance(2 * MINUTE);
    await tick(rig, ['mbp-sweep']);
    await tick(rig, ['mbp-sweep']);
    expect(rig.sim.sends).toHaveLength(1);
    expect(slotOf(node).run).toBeNull();
    expect(world.tracker.refs()).toStrictEqual([]);
  });

  it('[JOB-15] no result after the nudge: failed no-result, the session is cleared and the next pass is due at start plus 5 minutes (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'missing';
    await runFor(world, [rig], 3 * MINUTE);
    expect(rig.sim.nudges).toHaveLength(1);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('no-result');
    expect(slotOf(node).session.state).toBe('cleared');
    expect(slotOf(node).nextPickAt).toBe(inMinutes(5));
  });

  it('[JOB-16] three failed passes: needs-person, one notification, the lease is released and no lease is taken again (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'failed';
    await runFor(world, [rig], 20 * MINUTE);
    expect(rig.sim.sends).toHaveLength(3);
    expect(slotOf(node).session.state).toBe('needs-person');
    expect(
      rig.sim.core.calls.filter(
        (call) =>
          call.method === 'label' && JSON.stringify(call.args).includes('parked: job-passes'),
      ),
    ).toHaveLength(1);
    expect(node.cell.get().holds).toMatchObject([
      { scope: `slot:${slotOf(node).slot}`, cause: 'job-passes', attempt: 1, probing: false },
    ]);
    expect(slotOf(node).run).toBeNull();
    expect(world.tracker.refs()).toStrictEqual([]);
    const created = calls(node, 'createRef');
    await runFor(world, [rig], 10 * MINUTE);
    expect(calls(node, 'createRef')).toBe(created);
  });

  it('[JPK-04] the first park of a job slot waits about the base of the job park policy, 60 minutes (valid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'failed';
    await runFor(world, [rig], 20 * MINUTE);
    const record = node.cell.get().holds?.[0];
    const wait = Date.parse(record?.nextProbeAt ?? '') - world.clock.now();
    expect(wait).toBeGreaterThan(30 * MINUTE);
    expect(wait).toBeLessThan(90 * MINUTE);
  });

  it('[JPK-05] a failed probe pass parks the slot again with attempt 2 and a longer wait (invalid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'failed';
    await runFor(world, [rig], 20 * MINUTE);
    await value(
      node.cell.update((state) => ({
        ...state,
        holds: (state.holds ?? []).map((each) => ({ ...each, probing: true })),
        slots: state.slots.map((slot) => ({
          ...slot,
          failedInRow: 2,
          session: { ...slot.session, state: 'cleared' as const },
        })),
      })),
    );
    await runFor(world, [rig], 5 * MINUTE);
    expect(node.cell.get().holds).toMatchObject([
      { cause: 'job-passes', attempt: 2, probing: false },
    ]);
    expect(slotOf(node).session.state).toBe('needs-person');
  });

  it('[JPK-06] a good probe pass lifts the park and logs slot-unparked (valid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'failed';
    await runFor(world, [rig], 20 * MINUTE);
    rig.sim.result = 'completed';
    await value(
      node.cell.update((state) => ({
        ...state,
        holds: (state.holds ?? []).map((each) => ({ ...each, probing: true })),
        slots: state.slots.map((slot) => ({
          ...slot,
          failedInRow: 2,
          session: { ...slot.session, state: 'cleared' as const },
        })),
      })),
    );
    await runFor(world, [rig], 5 * MINUTE);
    expect(node.cell.get().holds ?? []).toHaveLength(0);
    expect(eventsOf(node, 'slot-unparked')).toHaveLength(1);
    expect(slotOf(node).failedInRow).toBe(0);
  });

  it('[JPK-07] a good pass of a slot with no park changes no hold and logs no unpark (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    await runFor(world, [rig], 8 * MINUTE);
    expect(eventsOf(node, 'pass-ended').length).toBeGreaterThan(0);
    expect(node.cell.get().holds ?? []).toHaveLength(0);
    expect(eventsOf(node, 'slot-unparked')).toHaveLength(0);
  });

  it('[JOB-35] the pass that trips the slot ends the harness and the room through the clear port while the run record is still held, and the slot stays needs-person (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'failed';
    await runFor(world, [rig], 20 * MINUTE);
    expect(rig.sim.clears).toHaveLength(3);
    expect(rig.sim.clears.map((clear) => clear.runHeld)).toStrictEqual([true, true, true]);
    expect(slotOf(node).session.state).toBe('needs-person');
    expect(slotOf(node).run).toBeNull();
  });

  it('[JOB-36] a harness that does not end on the tripping pass still ends the pass: the slot is needs-person, the lease is released and the run is dropped (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'failed';
    rig.sim.clearOutcome = 'needs-person';
    await runFor(world, [rig], 20 * MINUTE);
    expect(rig.sim.clears.at(-1)?.runHeld).toBe(true);
    expect(slotOf(node).session.state).toBe('needs-person');
    expect(node.cell.get().holds?.[0]?.cause).toBe('job-passes');
    expect(slotOf(node).run).toBeNull();
    expect(world.tracker.refs()).toStrictEqual([]);
  });
});

describe('jobs: the exceptional ends of a pass, and the triage pass', () => {
  it('[JOB-17] a pass past its limit gets esc and ends as pass-too-long (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 600 * MINUTE });
    await runFor(world, [rig], 31 * MINUTE);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('pass-too-long');
    expect(sentKeys(rig)).toContainEqual(['esc']);
  });

  it('[JOB-18] observe gives stuck: esc and failed stuck (exceptional)', async () => {
    const { world, node, rig } = one('sweep');
    await tick(rig);
    rig.sim.view = { kind: 'stuck', why: 'silent' };
    await world.clock.advance(TICK);
    await tick(rig);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('stuck');
    expect(sentKeys(rig)).toContainEqual(['esc']);
  });

  it('[JOB-19] standOnBase fails: failed stand-on-main and no send (exceptional)', async () => {
    const { node, rig } = one('sweep');
    rig.sim.baseFails = true;
    await tick(rig);
    expect(rig.sim.sends).toHaveLength(0);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('stand-on-main');
  });

  it('[JOB-20] send gives failed prompt-not-delivered: the pass ends with that cause (exceptional)', async () => {
    const { node, rig } = one('sweep');
    rig.sim.sendOutcome = { kind: 'failed', cause: 'prompt-not-delivered' };
    await tick(rig);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('prompt-not-delivered');
  });

  it('[JOB-21] a lease read fails at a beat: no new pass, and when the lease ends the pass gets esc and ends as lease-unknown (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 600 * MINUTE });
    await tick(rig);
    for (let at = 0; at < 400; at += 1) world.tracker.failNext('comments', 'outage');
    await runFor(world, [rig], 35 * MINUTE);
    expect(rig.sim.sends).toHaveLength(1);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('lease-unknown');
    expect(sentKeys(rig)).toContainEqual(['esc']);
    expect(slotOf(node).run).toBeNull();
  });

  it('[JOB-50] a lease read that fails backs off 30 s, 60 s, then up to the beat time, and a held beat resets it (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 600 * MINUTE });
    await tick(rig);
    await world.clock.advance(5 * MINUTE);
    for (let at = 0; at < 400; at += 1) world.tracker.failNext('comments', 'outage');
    await runFor(world, [rig], 4 * MINUTE);
    const attempts = eventsOf(node, 'lease-unknown').length;
    expect(attempts).toBeGreaterThanOrEqual(2);
    expect(attempts).toBeLessThanOrEqual(5);
    const mem = rig.memory.lease.slots.get('mbp-sweep');
    expect(mem?.nextBeatAt).toBeGreaterThan(world.clock.now() - 4 * MINUTE);
    expect(mem?.unknownCount).toBe(attempts);
  });

  it('[JOB-51] a lease that stays unknown after the backoff still ends the pass when the lease ends (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 600 * MINUTE });
    await tick(rig);
    for (let at = 0; at < 400; at += 1) world.tracker.failNext('comments', 'outage');
    await runFor(world, [rig], 35 * MINUTE);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('lease-unknown');
    expect(rig.memory.lease.slots.get('mbp-sweep')?.nextBeatAt).toBeUndefined();
    expect(rig.memory.lease.slots.get('mbp-sweep')?.unknownCount).toBe(0);
  });

  it('[JOB-22] the newest lease is another holder at a beat: esc, lease-lost and standby (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 600 * MINUTE });
    await tick(rig);
    await world.clock.advance(5 * MINUTE);
    seedLease(world, {
      id: 5000,
      job: 'sweep',
      holder: 'octo/lap/lap-sweep',
      vendor: 'gpt',
      leaseUntil: inMinutes(30, world.clock.now()),
      createdAt: isoOf(world.clock.now()),
    });
    await tick(rig);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('lease-lost');
    expect(sentKeys(rig)).toContainEqual(['esc']);
    expect(slotOf(node).run).toBeNull();
    expect(slotOf(node).failedInRow).toBe(0);
  });

  it('[JOB-23] a drain with a polish pass: no new pass and esc 30 minutes after the hold (exceptional)', async () => {
    const { world, node, rig } = one('polish', { passMs: 900 * MINUTE });
    await tick(rig);
    await value(
      node.cell.update((state) => ({
        ...state,
        hold: { at: isoOf(world.clock.now()), by: 'sigint' },
      })),
    );
    await world.clock.advance(29 * MINUTE);
    await tick(rig);
    expect(sentKeys(rig)).not.toContainEqual(['esc']);
    await world.clock.advance(MINUTE);
    await tick(rig);
    expect(sentKeys(rig)).toContainEqual(['esc']);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('stopped');
    expect(rig.sim.sends).toHaveLength(1);
  });

  it('[JOB-24] observe gives lost: failed session-lost (exceptional)', async () => {
    const { world, node, rig } = one('sweep');
    await tick(rig);
    rig.sim.view = { kind: 'lost' };
    await world.clock.advance(TICK);
    await tick(rig);
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('session-lost');
  });

  it('[JOB-41] --jobs triage and no lease: the ref claim/job-triage, one lease comment and one pass that names the triage phrase and the task file of the triage, next pass in 10 minutes (valid)', async () => {
    const { node, rig } = one('triage');
    await tick(rig);
    expect(node.world.tracker.refs()).toStrictEqual([jobRef('triage')]);
    expect(node.world.tracker.commentsOf(900)).toHaveLength(1);
    expect(rig.sim.sends).toHaveLength(1);
    expect(rig.sim.sends[0]?.line).toContain('You are triage octo/mbp/mbp-triage');
    expect(rig.sim.sends[0]?.line).toContain('triage the backlog');
    expect(slotOf(node).run?.entry).toBe('process/tasks/triage.md');
    expect(slotOf(node).nextPickAt).toBe(inMinutes(10));
  });

  it('[JOB-42] a completed triage pass ends with the outcome completed and a failed one with a failed pass that parks the slot after three in a row (valid, invalid)', async () => {
    const good = one('triage', { passMs: 2 * MINUTE });
    await runFor(good.world, [good.rig], 3 * MINUTE);
    expect(eventsOf(good.node, 'pass-ended')[0]?.detail?.['outcome']).toBe('completed');
    const bad = one('triage', { passMs: MINUTE });
    bad.rig.sim.result = 'failed';
    await runFor(bad.world, [bad.rig], 60 * MINUTE);
    expect(slotOf(bad.node).session.state).toBe('needs-person');
    expect(bad.node.cell.get().holds?.[0]?.cause).toBe('job-passes');
    expect(bad.world.tracker.refs()).toStrictEqual([]);
  });

  it('[JOB-43] a triage pass writes the intake input into its run folder and sends the order, and a board that fails still sends the order with the missing line and no file (valid, exceptional)', async () => {
    const good = one('triage');
    good.rig.sim.board.issues = [boardIssue(1, ['stage:plan']), boardIssue(2, [])];
    await tick(good.rig);
    const run = slotOf(good.node).run;
    const files = good.node.files.runFiles();
    expect(files[`${run?.runDir ?? ''}/inputs/intake.json`]).toContain('"pickableInPlan": 1');
    expect(files[`${run?.runDir ?? ''}/job-order.md`]).toContain('inputs/intake.json');
    expect(good.rig.sim.sends).toHaveLength(1);
    const bad = one('triage');
    bad.rig.sim.board.failure = 'gh: HTTP 502';
    await tick(bad.rig);
    const badRun = slotOf(bad.node).run;
    const badFiles = bad.node.files.runFiles();
    expect(badFiles[`${badRun?.runDir ?? ''}/inputs/intake.json`]).toBeUndefined();
    expect(badFiles[`${badRun?.runDir ?? ''}/job-order.md`]).toContain('intake input is missing');
    expect(bad.rig.sim.sends).toHaveLength(1);
    expect(eventsOf(bad.node, 'intake-input-missing')).toHaveLength(1);
    const sweep = one('sweep');
    await tick(sweep.rig);
    expect(sweep.rig.sim.board.reads).toBe(0);
  });

  it('[JOB-44] a triage pass whose runner take leaves no model work ends with no send, the outcome completed and the count in the summary (valid)', async () => {
    const world = jobWorld({ issues: [sampleIssue({ number: 1, labels: ['priority:P1'] })] });
    const node = jobNode(world, jobSlot('triage'));
    const rig = seamRig(node, { director: TAKES });
    rig.sim.board.issues = [boardIssue(1, ['priority:P1'])];
    await tick(rig);
    expect(rig.sim.sends).toHaveLength(0);
    const ended = eventsOf(node, 'pass-ended')[0]?.detail;
    expect(ended?.['outcome']).toBe('completed');
    expect(ended?.['cause']).toBeNull();
    expect(ended?.['summary']).toBe('the runner took 1 issues into plan; no model work');
    expect(slotOf(node).failedInRow).toBe(0);
    expect(world.tracker.labelsOf(1)).toContain('stage:plan');
    expect(rig.sim.clears).toHaveLength(1);
  });

  it('[JOB-45] the same rig with one issue that has no priority sends the order, and a rig with the take off sends it for a prioritized issue (invalid)', async () => {
    const world = jobWorld({ issues: [sampleIssue({ number: 1, labels: [] })] });
    const node = jobNode(world, jobSlot('triage'));
    const rig = seamRig(node, { director: TAKES });
    rig.sim.board.issues = [boardIssue(1, [])];
    await tick(rig);
    expect(rig.sim.sends).toHaveLength(1);
    expect(eventsOf(node, 'pass-ended')).toHaveLength(0);
    const off = jobWorld({ issues: [sampleIssue({ number: 1, labels: ['priority:P1'] })] });
    const offNode = jobNode(off, jobSlot('triage'));
    const offRig = seamRig(offNode, {
      director: { intake: { runnerTakes: false, skipIdlePass: true } },
    });
    offRig.sim.board.issues = [boardIssue(1, ['priority:P1'])];
    await tick(offRig);
    expect(offRig.sim.sends).toHaveLength(1);
    expect(off.tracker.labelsOf(1)).not.toContain('stage:plan');
  });

  it('[JOB-46] a bad result and a good result after the repair end the pass as completed with failedInRow 0 (valid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'bad';
    rig.sim.onNudge = () => {
      rig.sim.result = 'completed';
    };
    await runFor(world, [rig], 3 * MINUTE);
    expect(rig.sim.nudges).toHaveLength(1);
    expect(rig.sim.nudges[0]?.problemsFile).toContain('result-problems.md');
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['outcome']).toBe('completed');
    expect(slotOf(node).failedInRow).toBe(0);
  });

  it('[JOB-47] a pass that used its no-result nudge and then writes a bad result fails bad-result at once with no second follow-up (exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    rig.sim.result = 'missing';
    rig.sim.onNudge = () => {
      rig.sim.result = 'bad';
    };
    await runFor(world, [rig], 3 * MINUTE);
    expect(rig.sim.nudges).toHaveLength(1);
    expect(rig.sim.nudges[0]?.problemsFile).toBeUndefined();
    expect(eventsOf(node, 'pass-ended')[0]?.detail?.['cause']).toBe('bad-result');
    expect(eventsOf(node, 'job-result-invalid')).toHaveLength(1);
  });

  it('[JOB-48] the invalid-result event and the problems file hold field names only, never the text of the result (invalid, exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: 60 * MINUTE });
    await runFor(world, [rig], 30_000);
    const run = slotOf(node).run;
    const long = JSON.stringify({
      version: 1,
      runId: run?.runId,
      outcome: 'completed',
      summary: 'x'.repeat(600),
      note: 'none',
    });
    await value(node.files.runs.write(run?.runDir ?? '', 'result.json', long));
    rig.sim.view = { kind: 'turn-ended' };
    await tick(rig);
    expect(eventsOf(node, 'job-result-invalid')[0]?.detail).toStrictEqual({
      problems: ['summary'],
    });
    expect(JSON.stringify(node.log.events)).not.toContain('xxxxxxxxxx');
    const problems = node.files.runFiles()[`${run?.runDir ?? ''}/result-problems.md`] ?? '';
    expect(problems).not.toContain('xxxxxxxxxx');
    expect(problems).toContain('- summary');
  });

  it('[JOB-25] a slow tick never runs twice for one slot (valid)', async () => {
    const { rig } = one('sweep');
    const first = tick(rig);
    const second = tick(rig);
    await Promise.all([first, second]);
    expect(rig.sim.sends).toHaveLength(1);
    expect(rig.memory.running.size).toBe(0);
    expect(jobMemory().running.size).toBe(0);
  });

  it('[JOB-60] with no limit a job slot rests when one cause of a failed pass comes back, after two sends (valid)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    const open = { ...rig, ports: { ...rig.ports, failedPasses: NO_LIMIT } };
    rig.sim.result = 'failed';
    await runFor(world, [open], 20 * MINUTE);
    expect(rig.sim.sends).toHaveLength(2);
    expect(slotOf(node).session.state).toBe('needs-person');
    expect(node.cell.get().holds?.[0]?.evidence).toContain('came back with no good pass between');
  });

  it('[JOB-37] the failed passes that trip a slot are the number of the ports: 2 failed passes trip it after two sends and the default of 3 does not (valid, exceptional)', async () => {
    const { world, node, rig } = one('sweep', { passMs: MINUTE });
    const strict = { ...rig, ports: { ...rig.ports, failedPasses: 2 } };
    rig.sim.result = 'failed';
    await runFor(world, [strict], 20 * MINUTE);
    expect(rig.sim.sends).toHaveLength(2);
    expect(slotOf(node).session.state).toBe('needs-person');
    const calm = one('sweep', { passMs: MINUTE });
    calm.rig.sim.result = 'failed';
    await runFor(calm.world, [calm.rig], 20 * MINUTE);
    expect(calm.rig.sim.sends).toHaveLength(3);
  });
});

function sentKeys(rig: SimRig): readonly (readonly string[])[] {
  return rig.sim.core.calls
    .filter((call) => call.method === 'keys')
    .map((call) => (Array.isArray(call.args[1]) ? call.args[1].map(String) : []));
}

function failSelf(): never {
  return panic(new Error('not a job slot'));
}

function leaseRun(now: number, minutes: number) {
  const slot = jobSlot('sweep');
  return {
    ...sampleSlot().run,
    runId: 'none',
    issue: 900,
    state: 'job' as const,
    pull: null,
    claimRef: jobRef('sweep'),
    claimCommentId: 1000,
    leaseUntil: inMinutes(minutes, now),
    step: 'job-lease',
    head: SAMPLE_SHA,
    worktree: null,
    runDir: slot.slot,
    entry: null,
    promptSentAt: null,
    promptAttempts: 0,
    rounds: 0,
    nudges: 0,
    gateRounds: 0,
    pausedRounds: 0,
    dialogAnswers: 0,
    lastActivityAt: null,
    outcome: null,
    effectsDone: 0,
    finish: { released: false, worktreeRemoved: false, tracePosted: false, cleared: false },
    cause: null,
    releaseReason: null,
    phaseAt: isoOf(now),
    blockedSince: null,
    screenHash: null,
    lastWorkingAt: null,
    unknownSince: null,
  };
}
