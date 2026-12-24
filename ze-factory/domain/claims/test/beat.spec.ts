import { describe, expect, it } from '@rstest/core';
import { op, panic, run as runOp } from '@better-effect/kernel';
import { BEAT_INTERVAL_MS, beatInputOf, beatOnce, readOwnership, startBeat } from '../src/beat.ts';
import type { BeatInput } from '../src/beat.ts';
import { markersOf } from '../src/claim-io.ts';
import { claimLine } from '@better-effect/zf-process-rules';
import { freshTiming, isoOf } from '@better-effect/zf-model';
import { TrackerError } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import type { BeatEnd } from '../src/claim-types.ts';
import { OTHER_AGENT, WORKER, claimBody, comment, rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SHA,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleIssue,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { sampleClaimed } from '../src/testkit/sample-claimed.ts';

const ISSUE = 7;
const REF = 'claim/red-7';
const CLAIM_ID = 100;
const MIN = 60_000;
const OTHER_RUN = `${OTHER_AGENT}@20261218T095900Z`;
const LEASE = '2026-12-18T10:30:00Z';

function ownBody(run = SAMPLE_RUN, stage = 'red'): string {
  return claimLine({
    stage,
    worker: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    leaseUntil: LEASE,
    step: 'claim-an-item',
    head: undefined,
    run,
  });
}

function stateOf(): DirectorState {
  return sampleState({
    slots: [
      sampleSlot({
        phase: 'running',
        run: sampleRun({ issue: ISSUE, state: 'red', claimRef: REF, claimCommentId: CLAIM_ID }),
      }),
    ],
  });
}

function seeded(
  over: {
    readonly refs?: readonly string[];
    readonly extra?: readonly ReturnType<typeof comment>[];
  } = {},
): Rig {
  return rig({
    state: stateOf(),
    issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })],
    comments: {
      [ISSUE]: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody()), ...(over.extra ?? [])],
    },
    refs: over.refs ?? [REF],
  });
}

function inputOf(r: Rig, ends: BeatEnd[], patch: Partial<BeatInput> = {}): BeatInput {
  const claimed = sampleClaimed({
    issue: ISSUE,
    state: 'red',
    claimRef: REF,
    claimCommentId: CLAIM_ID,
  });
  return {
    ...beatInputOf({ ...r.ports, core: r.core, cell: r.cell, breakerMs: 5 * MIN }, claimed, (end) =>
      ends.push(end),
    ),
    ...patch,
  };
}

async function flush(): Promise<void> {
  for (let turn = 0; turn < 300; turn += 1) await Promise.resolve();
}

async function pass(r: Rig, ms: number): Promise<void> {
  await r.clock.advance(ms);
  await flush();
}

function names(r: Rig, method: string): number {
  return r.tracker.calls.filter((call) => call.method === method).length;
}

function leaseOf(r: Rig, id: number, issue = ISSUE): number {
  const body = r.tracker.commentsOf(issue).find((each) => each.id === id)?.body ?? '';
  return Date.parse(/lease-until=(\S+)/u.exec(body)?.[1] ?? '');
}

async function once(input: BeatInput): Promise<string> {
  const result = await beatOnce(input)({});
  return result.kind === 'ok' ? result.value.kind : result.kind;
}

describe('beat: unit tests generated from this BDD description: Given a run that holds a claim, When the beat timer or a beat runs, Then the lease of the own claim comment moves on, a lost claim stops the run without a write, and an unknown ownership writes nothing', () => {
  it('[ADBT-01] ten beats in forty minutes for each of two runs keep both leases in the future', async () => {
    const second = 8;
    const r = rig({
      state: sampleState({
        slots: [
          sampleSlot({
            phase: 'running',
            run: sampleRun({ issue: ISSUE, state: 'red', claimRef: REF, claimCommentId: CLAIM_ID }),
          }),
          sampleSlot({
            slot: 'mbp-worker-2',
            agentId: OTHER_AGENT,
            phase: 'running',
            run: sampleRun({
              runId: OTHER_RUN,
              issue: second,
              state: 'red',
              claimRef: 'claim/red-8',
              claimCommentId: 200,
            }),
          }),
        ],
      }),
      issues: [
        sampleIssue({ number: ISSUE, labels: ['stage:red'] }),
        sampleIssue({ number: second, labels: ['stage:red'] }),
      ],
      comments: {
        [ISSUE]: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody())],
        [second]: [
          comment(
            200,
            isoOf(SAMPLE_TIME),
            claimLine({
              stage: 'red',
              worker: OTHER_AGENT,
              model: SAMPLE_MODEL,
              leaseUntil: LEASE,
              step: 'x',
              head: undefined,
              run: OTHER_RUN,
            }),
          ),
        ],
      },
      refs: [REF, 'claim/red-8'],
    });
    const ends: BeatEnd[] = [];
    const base = { ...r.ports, core: r.core, cell: r.cell, breakerMs: 5 * MIN };
    const handles = [
      startBeat(
        beatInputOf(
          base,
          sampleClaimed({ issue: ISSUE, claimRef: REF, claimCommentId: CLAIM_ID, state: 'red' }),
          (end) => ends.push(end),
        ),
      ),
      startBeat(
        beatInputOf(
          base,
          sampleClaimed({
            slot: 'mbp-worker-2',
            runId: OTHER_RUN,
            issue: second,
            claimRef: 'claim/red-8',
            claimCommentId: 200,
            state: 'red',
          }),
          (end) => ends.push(end),
        ),
      ),
    ];
    await flush();
    for (let minute = 0; minute < 40; minute += 4) {
      await pass(r, BEAT_INTERVAL_MS);
      expect(leaseOf(r, CLAIM_ID)).toBeGreaterThan(r.clock.now());
      expect(leaseOf(r, 200, second)).toBeGreaterThan(r.clock.now());
    }
    expect(names(r, 'editComment')).toBe(20);
    expect(ends).toHaveLength(0);
    for (const handle of handles) handle.stop();
  });

  it('[ADBT-02] a beat edits the same comment: the count stays, lease-until moves 30 minutes, updated_at changes', async () => {
    const r = seeded();
    await r.clock.advance(5 * MIN);
    expect(await once(inputOf(r, []))).toBe('beaten');
    const [only] = r.tracker.commentsOf(ISSUE);
    expect(r.tracker.commentsOf(ISSUE)).toHaveLength(1);
    expect(only?.updatedAt).toBe(isoOf(SAMPLE_TIME + 5 * MIN));
    expect(leaseOf(r, CLAIM_ID)).toBe(SAMPLE_TIME + 35 * MIN);
    expect(r.cell.get().slots[0]?.run?.leaseUntil).toBe('2026-12-18T10:35:00Z');
  });

  it('[ADBT-03] the step and the head come from the state record', async () => {
    const r = seeded();
    await patchSlot(r.cell, SAMPLE_SLOT, (slot) => ({
      ...slot,
      run: slot.run === null ? null : { ...slot.run, step: 'write-tests', head: SAMPLE_SHA },
    }))({});
    await once(inputOf(r, []));
    const body = r.tracker.commentsOf(ISSUE)[0]?.body ?? '';
    expect(body).toContain(`step=write-tests head=${SAMPLE_SHA} run=${SAMPLE_RUN}`);
  });

  it('[ADBT-04] two beatNow calls never overlap: each beat reads twice and edits once before the next starts', async () => {
    const r = seeded();
    const handle = startBeat(inputOf(r, []));
    const [first, second] = await Promise.all([handle.beatNow()({}), handle.beatNow()({})]);
    expect([first.kind, second.kind]).toStrictEqual(['ok', 'ok']);
    expect(r.tracker.calls.map((call) => call.method)).toStrictEqual([
      'comments',
      'claimRefs',
      'editComment',
      'comments',
      'claimRefs',
      'editComment',
    ]);
    handle.stop();
  });

  it('[ADBT-05] stop ends the timer: no edit after it', async () => {
    const r = seeded();
    const handle = startBeat(inputOf(r, []));
    await flush();
    await pass(r, BEAT_INTERVAL_MS);
    expect(names(r, 'editComment')).toBe(1);
    handle.stop();
    await pass(r, 3 * BEAT_INTERVAL_MS);
    expect(names(r, 'editComment')).toBe(1);
    expect((await handle.beatNow()({})).kind).toBe('ok');
    expect(names(r, 'editComment')).toBe(1);
  });

  it('[ADBT-31] a beat that another step sent moves the next timer beat, so the two do not both write (valid)', async () => {
    const r = seeded();
    const handle = startBeat(inputOf(r, []));
    await flush();
    await pass(r, BEAT_INTERVAL_MS - 1000);
    await handle.beatNow()({});
    expect(names(r, 'editComment')).toBe(1);
    await pass(r, 1000);
    expect(names(r, 'editComment')).toBe(1);
    await pass(r, BEAT_INTERVAL_MS - 1000);
    expect(names(r, 'editComment')).toBe(2);
    expect(leaseOf(r, CLAIM_ID)).toBeGreaterThan(r.clock.now());
    handle.stop();
  });

  it('[ADBT-32] a timer that wakes while an explicit beat still runs does not beat again after it, and two explicit beats both write (exceptional, valid)', async () => {
    const r = seeded();
    const slow = {
      ...r.tracker,
      editComment: (id: number, body: string) =>
        op<{ errors: TrackerError }>('slow-edit')(async (ctx) => {
          await r.clock.sleep(5000);
          await ctx.use(r.tracker.editComment(id, body));
        }),
    };
    const handle = startBeat(inputOf(r, [], { tracker: slow }));
    await flush();
    await pass(r, BEAT_INTERVAL_MS - 1000);
    const explicit = runOp(handle.beatNow(), {}, { clock: r.clock });
    await flush();
    await pass(r, 6000);
    expect((await explicit).kind).toBe('ok');
    await pass(r, 6000);
    expect(names(r, 'editComment')).toBe(1);
    const reads = names(r, 'comments');
    await pass(r, 60_000);
    expect(names(r, 'comments')).toBe(reads);
    const third = runOp(handle.beatNow(), {}, { clock: r.clock });
    const fourth = runOp(handle.beatNow(), {}, { clock: r.clock });
    await flush();
    await pass(r, 6000);
    await pass(r, 6000);
    await Promise.all([third, fourth]);
    expect(names(r, 'editComment')).toBe(3);
    handle.stop();
  });

  it('[ADBT-36] held work keeps the timer beat out, a failure of the work reaches its caller and the beats go on, and a stop inside the work lets no beat follow (valid, exceptional)', async () => {
    const r = seeded();
    const handle = startBeat(inputOf(r, []));
    await flush();
    const error = new TrackerError({
      message: 'limit',
      class: 'rate-limited',
      status: undefined,
      write: true,
    });
    const limited = op<{ errors: TrackerError }>('limited')(async (ctx) => {
      await r.clock.sleep(2 * BEAT_INTERVAL_MS);
      return ctx.fail(error);
    });
    const held = runOp(handle.hold(limited), {}, { clock: r.clock });
    await flush();
    await pass(r, 2 * BEAT_INTERVAL_MS - 1000);
    expect(names(r, 'editComment')).toBe(0);
    await pass(r, 1000);
    expect(await held).toMatchObject({ kind: 'failure', error: { class: 'rate-limited' } });
    await pass(r, BEAT_INTERVAL_MS);
    const beaten = names(r, 'editComment');
    expect(beaten).toBeGreaterThan(0);
    const last = op('last')(async () => {
      handle.stop();
      return Promise.resolve('done');
    });
    expect(await handle.hold(last)({})).toMatchObject({ kind: 'ok', value: 'done' });
    await pass(r, 3 * BEAT_INTERVAL_MS);
    expect(names(r, 'editComment')).toBe(beaten);
  });

  it('[ADBT-33] a timer that wakes while an explicit beat fails to read waits its retry time and does not read at once (exceptional)', async () => {
    const r = seeded();
    const slow = {
      ...r.tracker,
      comments: (n: number) =>
        op<{ errors: TrackerError }>('slow-comments')(async (ctx) => {
          await r.clock.sleep(5000);
          return ctx.use(r.tracker.comments(n));
        }),
    };
    const handle = startBeat(inputOf(r, [], { tracker: slow }));
    await flush();
    await pass(r, BEAT_INTERVAL_MS - 1000);
    r.tracker.failNext('comments', 'outage');
    const explicit = runOp(handle.beatNow(), {}, { clock: r.clock });
    await flush();
    await pass(r, 6000);
    await explicit;
    expect(handle.ownership()).toBe('unknown');
    await pass(r, 6000);
    expect(names(r, 'comments')).toBe(1);
    await pass(r, 60_000);
    await pass(r, 6000);
    expect(handle.ownership()).toBe('verified');
    handle.stop();
  });

  it('[ADBT-34] an edit that waits 3 minutes in the write lane does not move the next ownership read: it comes one interval after the time of the lease (exceptional)', async () => {
    const r = seeded();
    const waits = {
      ...r.tracker,
      editComment: (id: number, body: string) =>
        op<{ errors: TrackerError }>('lane-edit')(async (ctx) => {
          await r.clock.sleep(3 * MIN);
          await ctx.use(r.tracker.editComment(id, body));
        }),
    };
    const handle = startBeat(inputOf(r, [], { tracker: waits }));
    await flush();
    await pass(r, BEAT_INTERVAL_MS);
    expect(names(r, 'comments')).toBe(1);
    await pass(r, 3 * MIN);
    expect(names(r, 'editComment')).toBe(1);
    await pass(r, BEAT_INTERVAL_MS - 3 * MIN - 1000);
    expect(names(r, 'comments')).toBe(1);
    await pass(r, 1000);
    expect(names(r, 'comments')).toBe(2);
    handle.stop();
  });

  it('[ADBT-35] an explicit beat that spans the wake of the timer holds the next beat back only until one interval after its own lease time (exceptional)', async () => {
    const r = seeded();
    const waits = {
      ...r.tracker,
      editComment: (id: number, body: string) =>
        op<{ errors: TrackerError }>('lane-edit')(async (ctx) => {
          await r.clock.sleep(3 * MIN);
          await ctx.use(r.tracker.editComment(id, body));
        }),
    };
    const handle = startBeat(inputOf(r, [], { tracker: waits }));
    await flush();
    await pass(r, BEAT_INTERVAL_MS - MIN);
    const explicit = runOp(handle.beatNow(), {}, { clock: r.clock });
    await flush();
    await pass(r, MIN);
    await pass(r, 2 * MIN);
    expect((await explicit).kind).toBe('ok');
    await flush();
    expect(names(r, 'comments')).toBe(1);
    await pass(r, BEAT_INTERVAL_MS - 3 * MIN);
    expect(names(r, 'comments')).toBe(2);
    handle.stop();
  });

  it('[ADBT-06] a record whose comment id is not the own claim gets no edit', async () => {
    const r = seeded();
    expect(await once(inputOf(r, [], { claimCommentId: 999 }))).toBe('unknown');
    expect(names(r, 'editComment')).toBe(0);
    expect(r.log.events.map((event) => event.event)).toContain('beat-comment-mismatch');
  });

  it('[ADBT-07] readOwnership with the own ref missing is verified with refPresent false', async () => {
    const r = seeded({ refs: [] });
    const own = await readOwnership(r.tracker, { issue: ISSUE, runId: SAMPLE_RUN, ref: REF })({});
    expect(own.kind === 'ok' ? own.value.kind : '').toBe('verified');
    expect(own.kind === 'ok' && own.value.kind === 'verified' ? own.value.refPresent : true).toBe(
      false,
    );
  });

  it('[ADBT-08] a claim of another run is newest: esc goes to the session, no edit, onEnd ownership-lost, the timer stops', async () => {
    const other = comment(
      300,
      isoOf(SAMPLE_TIME + MIN),
      claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE }),
    );
    const r = seeded({ extra: [other] });
    const ends: BeatEnd[] = [];
    const handle = startBeat(inputOf(r, ends));
    await flush();
    await pass(r, BEAT_INTERVAL_MS);
    expect(ends.map((end) => end.kind)).toStrictEqual(['ownership-lost']);
    expect(names(r, 'editComment')).toBe(0);
    expect(names(r, 'postComment')).toBe(0);
    expect(
      r.core.calls.filter((call) => call.method === 'keys').map((call) => call.args),
    ).toStrictEqual([[SAMPLE_SLOT, ['esc']]]);
    expect(handle.ownership()).toBe('lost');
    const reads = names(r, 'comments');
    await pass(r, 3 * BEAT_INTERVAL_MS);
    expect(names(r, 'comments')).toBe(reads);
    expect(r.tracker.refs()).toStrictEqual([REF]);
  });

  it('[ADBT-09] a holder of another state deletes the own ref, a holder of the same state keeps it', async () => {
    const otherState = comment(
      300,
      isoOf(SAMPLE_TIME + MIN),
      claimBody({ stage: 'plan', run: OTHER_RUN, leaseUntil: LEASE }),
    );
    const a = seeded({ extra: [otherState] });
    expect(await once(inputOf(a, []))).toBe('lost');
    expect(a.tracker.refs()).toStrictEqual([]);
    const sameState = comment(
      300,
      isoOf(SAMPLE_TIME + MIN),
      claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE }),
    );
    const b = seeded({ extra: [sameState] });
    expect(await once(inputOf(b, []))).toBe('lost');
    expect(b.tracker.refs()).toStrictEqual([REF]);
  });

  it('[ADBT-10] a released marker with the own run id that this run did not post is lost', async () => {
    const released = comment(
      301,
      isoOf(SAMPLE_TIME + MIN),
      `RELEASED stage=red worker=${SAMPLE_AGENT} lease-until=none reason=stopped run=${SAMPLE_RUN}`,
    );
    const r = seeded({ extra: [released] });
    expect(await once(inputOf(r, []))).toBe('lost');
    expect(names(r, 'editComment')).toBe(0);
  });

  it('[ADBT-37] a released marker of the own run stops the beat with no esc and no end while the run finishes, and one with lease-expired is still lost (valid, exceptional)', async () => {
    for (const [reason, result, kinds] of [
      ['handoff', 'stopped', []],
      ['lease-expired', 'lost', ['ownership-lost']],
    ] as const) {
      const body = `RELEASED stage=red worker=${SAMPLE_AGENT} lease-until=none reason=${reason} run=${SAMPLE_RUN}`;
      const r = seeded({ extra: [comment(301, isoOf(SAMPLE_TIME + MIN), body)] });
      await patchSlot(r.cell, SAMPLE_SLOT, (slot) => ({ ...slot, phase: 'finishing' }))({});
      const ends: BeatEnd[] = [];
      const handle = startBeat(inputOf(r, ends));
      await flush();
      expect(await handle.beatNow()({})).toMatchObject({ kind: 'ok', value: { kind: result } });
      expect(ends.map((end) => end.kind)).toStrictEqual(kinds);
      expect(r.core.calls.filter((call) => call.method === 'keys')).toHaveLength(kinds.length);
      const reads = names(r, 'comments');
      await pass(r, 3 * BEAT_INTERVAL_MS);
      expect(names(r, 'comments')).toBe(reads);
      expect(names(r, 'editComment')).toBe(0);
    }
  });

  it('[ADBT-11] three failed reads write nothing, and the next good read beats at once', async () => {
    const r = seeded();
    const input = inputOf(r, []);
    for (let each = 0; each < 3; each += 1) r.tracker.failNext('comments', 'outage');
    const handle = startBeat(input);
    const failures: number[] = [];
    for (let each = 0; each < 3; each += 1) {
      const result = await handle.beatNow()({});
      if (result.kind === 'ok' && result.value.kind === 'unknown')
        failures.push(result.value.failures);
    }
    expect(failures).toStrictEqual([1, 2, 3]);
    expect(names(r, 'editComment')).toBe(0);
    expect(handle.ownership()).toBe('unknown');
    const last = await handle.beatNow()({});
    expect(last.kind === 'ok' ? last.value.kind : '').toBe('beaten');
    expect(handle.ownership()).toBe('verified');
    handle.stop();
  });

  it('[ADBT-12] an unrecognized read in the last minute of the lease ends with ownership-unknown once, names the failure class and writes nothing', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    await patchSlot(r.cell, SAMPLE_SLOT, (slot) => ({
      ...slot,
      run: slot.run === null ? null : { ...slot.run, leaseUntil: isoOf(SAMPLE_TIME + 30_000) },
    }))({});
    const handle = startBeat(inputOf(r, ends));
    for (let each = 0; each < 4; each += 1) r.tracker.failNext('comments', 'unrecognized');
    for (let each = 0; each < 4; each += 1) await handle.beatNow()({});
    expect(ends).toStrictEqual([
      { kind: 'ownership-unknown', why: 'ownership-unknown: unrecognized' },
    ]);
    expect(names(r, 'editComment')).toBe(0);
    expect(names(r, 'postComment')).toBe(0);
    expect(names(r, 'deleteRef')).toBe(0);
    handle.stop();
  });

  it('[ADBT-13] an unknown ownership past the lease sends no esc, and the beat keeps reading (invalid)', async () => {
    const r = seeded();
    const handle = startBeat(inputOf(r, []));
    await patchSlot(r.cell, SAMPLE_SLOT, (slot) => ({
      ...slot,
      run: slot.run === null ? null : { ...slot.run, leaseUntil: '2026-12-18T09:00:00Z' },
    }))({});
    r.tracker.failNext('comments', 'outage');
    r.tracker.failNext('comments', 'outage');
    await handle.beatNow()({});
    await handle.beatNow()({});
    expect(r.core.calls.filter((call) => call.method === 'keys')).toHaveLength(0);
    expect(handle.ownership()).toBe('unknown');
    handle.stop();
  });

  it('[ADBT-24] a lapsed lease with a verified read after the outage edits the lease and sends no esc (valid)', async () => {
    const r = seeded();
    const handle = startBeat(inputOf(r, []));
    await patchSlot(r.cell, SAMPLE_SLOT, (slot) => ({
      ...slot,
      run: slot.run === null ? null : { ...slot.run, leaseUntil: '2026-12-18T09:00:00Z' },
    }))({});
    r.tracker.failNext('comments', 'outage');
    await handle.beatNow()({});
    expect(handle.ownership()).toBe('unknown');
    await handle.beatNow()({});
    expect(handle.ownership()).toBe('verified');
    expect(names(r, 'editComment')).toBe(1);
    expect(r.core.calls.filter((call) => call.method === 'keys')).toHaveLength(0);
    handle.stop();
  });

  it('[ADBT-14] an own ref that is gone is created again and the beat goes on', async () => {
    const r = rig({
      state: stateOf(),
      issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })],
      comments: { [ISSUE]: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody())] },
      remote: { main: SAMPLE_SHA },
    });
    expect(await once(inputOf(r, []))).toBe('beaten');
    expect(r.tracker.refs()).toStrictEqual([REF]);
  });

  it('[ADBT-20] an own ref that is gone with no readable sha of main still beats', async () => {
    const r = seeded({ refs: [] });
    r.git.failNext('remoteHead', 'offline');
    expect(await once(inputOf(r, []))).toBe('beaten');
    expect(names(r, 'createRef')).toBe(0);
  });

  it('[ADBT-15] a refused re-create with another claim as holder is lost', async () => {
    const r = rig({
      state: stateOf(),
      issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })],
      comments: { [ISSUE]: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody())] },
      remote: { main: SAMPLE_SHA },
    });
    r.tracker.before('createRef', async () => {
      r.tracker.addComment(
        ISSUE,
        comment(
          400,
          isoOf(SAMPLE_TIME + MIN),
          claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LEASE }),
        ),
      );
      await r.tracker.createRef(REF, SAMPLE_SHA)({});
    });
    expect(await once(inputOf(r, []))).toBe('lost');
    expect(names(r, 'editComment')).toBe(0);
  });

  it('[ADBT-16] an edit that timed out and landed is not edited twice', async () => {
    const r = seeded();
    r.tracker.failNext('editComment', 'ambiguous-write', { applied: true });
    expect(await once(inputOf(r, []))).toBe('beaten');
    expect(names(r, 'editComment')).toBe(1);
  });

  it('[ADBT-17] an edit that timed out and did not land is unknown and writes nothing more', async () => {
    const r = seeded();
    await r.clock.advance(MIN);
    r.tracker.failNext('editComment', 'ambiguous-write', { applied: false });
    expect(await once(inputOf(r, []))).toBe('unknown');
    expect(names(r, 'editComment')).toBe(1);
  });

  it('[ADBT-18] beatInputOf takes the worker and the model from the state record', () => {
    const r = seeded();
    const input = inputOf(r, []);
    expect(input.fields).toStrictEqual({ worker: WORKER.agentId, model: WORKER.model });
    expect(input.progress()).toStrictEqual({ step: 'claim-an-item', head: SAMPLE_SHA });
    const marker = markersOf(r.tracker.commentsOf(ISSUE))[0];
    expect(marker?.kind === 'claim' ? marker.id : panic(new Error('no claim'))).toBe(CLAIM_ID);
  });

  it('[ADBT-19] a missing claim marker is lost', async () => {
    const r = rig({
      state: stateOf(),
      issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })],
      refs: [REF],
    });
    expect(await once(inputOf(r, []))).toBe('lost');
  });

  it('[ADBT-21] a beat that sees a new step records it in the timing at the clock (valid)', async () => {
    const r = seeded();
    const timing = freshTiming('claim-an-item', isoOf(SAMPLE_TIME));
    await patchSlot(r.cell, SAMPLE_SLOT, (slot) =>
      slot.run === null ? slot : { ...slot, run: { ...slot.run, step: 'write-the-code', timing } },
    )({});
    await r.clock.advance(MIN);
    expect(await once(inputOf(r, []))).toBe('beaten');
    expect(r.cell.get().slots[0]?.run?.timing?.steps).toStrictEqual([
      { step: 'claim-an-item', at: isoOf(SAMPLE_TIME) },
      { step: 'write-the-code', at: isoOf(r.clock.now()) },
    ]);
  });

  it('[ADBT-22] a beat on a step that is already the last one adds nothing, and a run with no timing gets none (valid, regression)', async () => {
    const r = seeded();
    const timing = freshTiming('claim-an-item', isoOf(SAMPLE_TIME));
    await patchSlot(r.cell, SAMPLE_SLOT, (slot) =>
      slot.run === null ? slot : { ...slot, run: { ...slot.run, timing } },
    )({});
    await r.clock.advance(MIN);
    expect(await once(inputOf(r, []))).toBe('beaten');
    expect(r.cell.get().slots[0]?.run?.timing).toStrictEqual(timing);
    const bare = seeded();
    await bare.clock.advance(MIN);
    expect(await once(inputOf(bare, []))).toBe('beaten');
    expect(bare.cell.get().slots[0]?.run).not.toHaveProperty('timing');
  });

  it('[ADBT-23] a beat whose lease edit fails records no step (exceptional)', async () => {
    const r = seeded();
    const timing = freshTiming('claim-an-item', isoOf(SAMPLE_TIME));
    await patchSlot(r.cell, SAMPLE_SLOT, (slot) =>
      slot.run === null ? slot : { ...slot, run: { ...slot.run, step: 'write-the-code', timing } },
    )({});
    await r.clock.advance(MIN);
    r.tracker.failNext('editComment', 'ambiguous-write', { applied: false });
    expect(await once(inputOf(r, []))).toBe('unknown');
    expect(r.cell.get().slots[0]?.run?.timing).toStrictEqual(timing);
  });

  it('[ADBT-24] the standing is lost and the proof is gone before the beat sends esc and deletes the ref (exceptional)', async () => {
    const r = seeded();
    const standings: (string | undefined)[] = [];
    const watched = { of: (): string | undefined => undefined };
    const core = {
      ...r.core,
      keys: (...args: Parameters<typeof r.core.keys>) => {
        standings.push(watched.of());
        return r.core.keys(...args);
      },
    };
    r.tracker.before('deleteRef', () => {
      standings.push(watched.of());
    });
    const handle = startBeat(inputOf(r, [], { core }));
    watched.of = () => handle.standing?.();
    await handle.beatNow()({});
    expect(handle.standing?.()).toBe('sound');
    expect(handle.proof?.()).toBeDefined();
    r.tracker.addComment(
      ISSUE,
      comment(
        300,
        isoOf(SAMPLE_TIME + MIN),
        claimBody({ stage: 'plan', run: OTHER_RUN, leaseUntil: LEASE }),
      ),
    );
    await handle.beatNow()({});
    expect(standings).toStrictEqual(['lost', 'lost']);
    expect(handle.proof?.()).toBeUndefined();
    handle.stop();
  });
});
