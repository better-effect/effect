import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { DEFAULT_TUNING, isoOf, leaseUntilOf, startedAtOf } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord, StateError } from '@better-effect/zf-model';
import {
  FATAL_CLASSES,
  NO_STOP,
  applyStop,
  capsReached,
  checkBreakers,
  drain,
  drainStatusLine,
  drainingLine,
  endAll,
  endLineInputOf,
  exitCodeOf,
  holdFor,
  leaseLeftLine,
  liftHold,
  liveClaimLine,
  mayLiftHold,
  onceDone,
  readTeamStop,
  runTable,
  slotTripped,
  stopKind,
  stopNow,
  stoppingLine,
  teamStopLine,
} from '../src/stop.ts';
import { HURRY_STEP_MS } from '../src/stop-policy.ts';
import { breakerHolds } from '../src/breakers.ts';
import { leaseRecord } from '@better-effect/zf-jobs';
import type { EndLineResult } from '@better-effect/zf-jobs';
import type { EndReport, StopSignal } from '../src/steps.ts';
import { jobSlot, leaseComment } from '@better-effect/zf-jobs/testkit';
import { runningSlot, stopRig } from './support/stop-rig.ts';
import type { StopRig } from './support/stop-rig.ts';
import {
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  sampleIssue,
  sampleLimits,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';

const NONE = { sigint: 0, sigterm: 0 };

function kind(patch: Partial<Parameters<typeof stopKind>[0]> = {}): StopSignal {
  return stopKind({
    signals: NONE,
    stopFile: undefined,
    teamStop: undefined,
    onceDone: false,
    previous: NO_STOP,
    ...patch,
  });
}

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await operation({});
  if (result.kind !== 'ok') return panic(new Error(`the op did not return: ${result.kind}`));
  return result.value;
}

function calls(r: StopRig): readonly string[] {
  return r.core.calls.map((call) => call.method);
}

function noBannedCalls(r: StopRig): void {
  expect(calls(r)).not.toContain('open');
  const keys = r.core.calls.filter((call) => call.method === 'keys').flatMap((call) => call.args);
  expect(JSON.stringify(keys)).not.toContain('ctrl+c');
}

function notPosted(r: StopRig): boolean {
  return r.log.events.some((event) => event.event === 'end-line-not-posted');
}

function slotOf(r: StopRig, name: string): SlotRecord | undefined {
  return r.cell.get().slots.find((each) => each.slot === name);
}

function jobStopRig(
  over: {
    readonly phase?: SlotRecord['phase'];
    readonly working?: boolean;
    readonly leaseUntilMinutes?: number;
    readonly otherHolderNewer?: boolean;
  } = {},
): StopRig {
  const minutes = over.leaseUntilMinutes ?? 25;
  const until = leaseUntilOf(SAMPLE_TIME, minutes * 60_000);
  const slot = jobSlot('sweep', 'mbp', {
    phase: over.phase ?? 'free',
    run: leaseRecord({
      self: {
        slot: 'mbp-sweep',
        job: 'sweep',
        agentId: 'octo/mbp/mbp-sweep',
        model: 'claude-sonnet-5-5',
        vendor: 'claude',
      },
      issue: SAMPLE_SWEEP_LOG,
      leaseUntil: until,
      commentId: 501,
      now: SAMPLE_TIME,
    }),
  });
  const own = leaseComment({
    id: 501,
    job: 'sweep',
    holder: 'octo/mbp/mbp-sweep',
    leaseUntil: until,
  });
  const other = leaseComment({
    id: 502,
    job: 'sweep',
    holder: 'ann/laptop/ann-sweep',
    leaseUntil: until,
    createdAt: isoOf(SAMPLE_TIME + 1000),
  });
  return stopRig({
    slots: [slot],
    refs: ['claim/job-sweep'],
    comments: { [SAMPLE_SWEEP_LOG]: over.otherHolderNewer === true ? [own, other] : [own] },
    ...(over.working === undefined ? {} : { working: over.working }),
  });
}

const KEPT_REF = 'claim/red-7';
const END = { ledger: [], live: [], usageUnknown: 0 };

async function keptRig(): Promise<StopRig> {
  const kept = sampleRun({
    issue: 7,
    claimCommentId: null,
    claimRef: KEPT_REF,
    phaseAt: isoOf(SAMPLE_TIME),
    cause: 'claim-ref-kept',
  });
  const slot = runningSlot('mbp-worker-1', 7, { phase: 'free', run: kept });
  const r = stopRig({ slots: [slot], refs: [KEPT_REF] });
  await value(r.ports.files.write(kept.runDir, 'ref-created', ''));
  return r;
}

function staysKept(r: StopRig): void {
  expect(r.finished).toStrictEqual([]);
  expect(r.ended.map((each) => each.liveClaims)).toStrictEqual([[]]);
  expect(slotOf(r, 'mbp-worker-1')).toMatchObject({ phase: 'free', run: { claimRef: KEPT_REF } });
}

function twoRunning(): readonly SlotRecord[] {
  return [runningSlot('mbp-worker-1', 7), runningSlot('mbp-worker-2', 8)];
}

describe('stop: unit tests generated from this BDD description: Given the signals, the stop file, the sweep log and the caps of a start, When the stop functions run, Then one signal drains and a second stops for a resume, a stop holds until a person lifts it, a drain ends every run by itself, a stop-now releases each claim within two minutes or names it, the end line is posted once, no session closes and ctrl+c is never sent', () => {
  it('[ADST-01] no signal, no file, no team stop and no once gives none', () => {
    expect(kind()).toStrictEqual(NO_STOP);
  });

  it('[ADST-02] one SIGINT or one SIGTERM drains with the cause sigint', () => {
    expect(kind({ signals: { sigint: 1, sigterm: 0 } })).toMatchObject({
      kind: 'drain',
      by: 'sigint',
      reason: 'drain',
    });
    expect(kind({ signals: { sigint: 0, sigterm: 1 } })).toMatchObject({
      kind: 'drain',
      by: 'sigint',
    });
  });

  it('[ADST-03] two signals of any kind stop for a resume, and so does a third one (valid)', () => {
    expect(kind({ signals: { sigint: 2, sigterm: 0 } })).toMatchObject({
      kind: 'resume',
      reason: 'resume',
    });
    expect(kind({ signals: { sigint: 1, sigterm: 1 } }).kind).toBe('resume');
    expect(kind({ signals: { sigint: 3, sigterm: 0 } }).kind).toBe('resume');
  });

  it('[ADST-04] the stop file: drain, resume, now, a flag word, and any other word are read as written', () => {
    expect(kind({ stopFile: 'drain' })).toMatchObject({ kind: 'drain', by: 'stop-file' });
    expect(kind({ stopFile: 'now' })).toMatchObject({ kind: 'now', by: 'stop-file' });
    expect(kind({ stopFile: 'drain flag\n' })).toMatchObject({ kind: 'drain', by: 'stop-flag' });
    expect(kind({ stopFile: 'now flag\n' })).toMatchObject({ kind: 'now', by: 'stop-flag' });
    expect(kind({ stopFile: 'resume flag\n' })).toMatchObject({
      kind: 'resume',
      by: 'stop-flag',
      reason: 'resume',
    });
    expect(kind({ stopFile: 'later' })).toMatchObject({ kind: 'drain', by: 'stop-file' });
    expect(kind({ stopFile: '' })).toMatchObject({ kind: 'drain' });
  });

  it('[ADST-05] a stop never weakens: a drain file after a stop-now stays a stop-now', () => {
    const previous: StopSignal = { kind: 'now', by: 'sigint', reason: 'now', why: 'x' };
    expect(kind({ previous, stopFile: 'drain' })).toBe(previous);
    expect(kind({ previous, stopFile: 'resume flag\n' })).toBe(previous);
  });

  it('[ADST-06] a team stop line drains nothing, it is a hold of the claims, and a done --once drains with the reason once and no hold cause', () => {
    expect(kind({ teamStop: 'STOP CONTRIBUTE' })).toMatchObject({ kind: 'none' });
    expect(kind({ onceDone: true })).toMatchObject({
      kind: 'drain',
      by: undefined,
      reason: 'once',
    });
  });

  it('[ADST-07] onceDone: every worker with no run did a run or found no line; a slot with a run, and no --once, are not done', () => {
    const idle = sampleSlot({ runsDone: 0 });
    const done = sampleSlot({ slot: 'mbp-worker-2', runsDone: 1 });
    const state = sampleState({ slots: [idle, done] });
    expect(onceDone(state, true, new Set())).toBe(false);
    expect(onceDone(state, true, new Set([idle.slot]))).toBe(true);
    expect(onceDone(state, false, new Set([idle.slot]))).toBe(false);
    const busy = sampleState({ slots: [runningSlot('mbp-worker-1', 7, { runsDone: 1 })] });
    expect(onceDone(busy, true, new Set())).toBe(false);
    expect(onceDone(sampleState({ slots: [] }), true, new Set())).toBe(false);
  });

  it('[ADST-08] capsReached with every cap null gives nothing', () => {
    expect(capsReached({ state: sampleState(), now: SAMPLE_TIME })).toBeUndefined();
  });

  it('[ADST-09] --max-items stops at the count, not before', () => {
    const caps = { only: null, maxItems: 2, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null };
    const at = (runs: number) =>
      capsReached({
        state: sampleState({ caps, counters: { runs, prsOpened: 0, failedAt: [] } }),
        now: SAMPLE_TIME,
      });
    expect(at(1)).toBeUndefined();
    expect(at(3)).toMatchObject({
      kind: 'drain',
      by: 'cap',
      reason: 'cap',
      cap: { flag: 'max-items', current: 3, configured: 2 },
    });
  });

  it('[ADST-10] --max-items-per-slot stops only when every worker did its runs', () => {
    const caps = { only: null, maxItems: null, maxItemsPerSlot: 1, maxMinutes: null, maxPrs: null };
    const at = (counts: readonly number[]) =>
      capsReached({
        state: sampleState({
          caps,
          slots: counts.map((runsDone, index) =>
            sampleSlot({ slot: `s${String(index)}`, runsDone }),
          ),
        }),
        now: SAMPLE_TIME,
      });
    expect(at([1, 0])).toBeUndefined();
    expect(at([1, 3])).toMatchObject({
      reason: 'cap',
      cap: { flag: 'max-items-per-slot', current: 1, configured: 1 },
    });
  });

  it('[ADST-11] --max-minutes stops at minute 30 and not at minute 29', () => {
    const caps = {
      only: null,
      maxItems: null,
      maxItemsPerSlot: null,
      maxMinutes: 30,
      maxPrs: null,
    };
    const state = sampleState({ caps });
    const started = Date.parse(state.startedAt);
    expect(capsReached({ state, now: started + 29 * 60_000 })).toBeUndefined();
    expect(capsReached({ state, now: started + 30 * 60_000 })).toMatchObject({
      cap: { flag: 'max-minutes', current: 30, configured: 30 },
      reason: 'cap',
    });
  });

  it('[ADST-12] six failed runs in 30 minutes give no stop signal, and start the failed-runs hold; five, or six over 31 minutes, start nothing (valid, invalid)', () => {
    const at = (offsets: readonly number[]) => {
      const state = sampleState({
        slots: [1, 2, 3, 4].map((index) =>
          sampleSlot({ slot: `w${String(index)}`, agentId: `octo/mbp/w${String(index)}` }),
        ),
        counters: {
          runs: 0,
          prsOpened: 0,
          failedAt: offsets.map((offset) => isoOf(SAMPLE_TIME - offset * 60_000)),
        },
      });
      return {
        signal: capsReached({ state, now: SAMPLE_TIME }),
        holds: breakerHolds({
          state,
          now: SAMPLE_TIME,
          limits: sampleLimits(),
          breakers: DEFAULT_TUNING.breakers,
        }).map((start) => start.cause),
      };
    };
    expect(at([1, 2, 3, 4, 5, 6])).toStrictEqual({ signal: undefined, holds: ['failed-runs'] });
    expect(at([1, 2, 3, 4, 5])).toStrictEqual({ signal: undefined, holds: [] });
    expect(at([31, 32, 33, 34, 35, 36])).toStrictEqual({ signal: undefined, holds: [] });
  });

  it('[ADST-13] a fatal class gives no stop signal from capsReached, the control step confirms it with a probe (valid)', () => {
    expect(FATAL_CLASSES).toStrictEqual(['credentials-lost', 'permission-denied', 'runner-fault']);
    expect(capsReached({ state: sampleState(), now: SAMPLE_TIME })).toBeUndefined();
  });

  it('[ADST-14] teamStopLine matches the bare line and the line for the prefix, and nothing else', () => {
    const trusted = (body: string): readonly { body: string; trusted: boolean }[] => [
      { body, trusted: true },
    ];
    expect(teamStopLine(trusted('a\nSTOP CONTRIBUTE\nb'), 'mbp')).toBe('STOP CONTRIBUTE');
    expect(teamStopLine(trusted('STOP CONTRIBUTE mbp'), 'mbp')).toBe('STOP CONTRIBUTE mbp');
    expect(teamStopLine(trusted('STOP CONTRIBUTE other'), 'mbp')).toBeUndefined();
    expect(teamStopLine(trusted('please STOP CONTRIBUTE'), 'mbp')).toBeUndefined();
    expect(teamStopLine([{ body: 'STOP CONTRIBUTE', trusted: false }], 'mbp')).toBeUndefined();
  });

  it('[ADST-15] a hold by the sweep log may not be lifted while its line is in the body; any other hold may', () => {
    expect(mayLiftHold({ hold: { at: 'x', by: 'sweep-log' }, teamStop: 'STOP CONTRIBUTE' })).toBe(
      false,
    );
    expect(mayLiftHold({ hold: { at: 'x', by: 'sweep-log' }, teamStop: undefined })).toBe(true);
    expect(mayLiftHold({ hold: { at: 'x', by: 'sigint' }, teamStop: 'STOP CONTRIBUTE' })).toBe(
      true,
    );
    expect(mayLiftHold({ hold: null, teamStop: 'STOP CONTRIBUTE' })).toBe(true);
  });

  it('[ADST-16] liftHold clears the hold, holdFor names its cause and time', () => {
    const held = sampleState({ hold: holdFor('sigint', SAMPLE_TIME) });
    expect(held.hold).toStrictEqual({ at: isoOf(SAMPLE_TIME), by: 'sigint' });
    expect(liftHold(held).hold).toBeNull();
    const free = sampleState();
    expect(liftHold(free)).toBe(free);
  });

  it('[ADST-17] exitCodeOf gives 0 for drain, now, once, cap and no-slot, and 4 for breaker, error and crash', () => {
    for (const reason of ['drain', 'now', 'once', 'cap', 'no-slot'] as const)
      expect(exitCodeOf(reason)).toBe(0);
    for (const reason of ['breaker', 'error', 'crash'] as const) expect(exitCodeOf(reason)).toBe(4);
  });

  it('[ADST-18] slotTripped needs the limit of model failures in a row of a worker', () => {
    expect(slotTripped(sampleSlot({ failedInRow: 2 }), 3)).toBe(false);
    expect(slotTripped(sampleSlot({ failedInRow: 3 }), 3)).toBe(true);
    expect(slotTripped(sampleSlot({ failedInRow: 3 }), 4)).toBe(false);
    expect(slotTripped(sampleSlot({ failedInRow: 3, role: 'sweep' }), 3)).toBe(false);
  });

  it('[ADST-19] the lines: stopping, status, table, live claim, the stamp of a run and the end line input', () => {
    expect(stoppingLine(2, '--max-minutes 60 reached')).toBe(
      'contribute: stopping (--max-minutes 60 reached). 2 runs still work. Press Ctrl+C again to leave them to the next start, or run pnpm contribute --stop now to end them.',
    );
    expect(drainingLine('--max-minutes 60 reached')).toBe(
      'contribute: the runner already drains (--max-minutes 60 reached). Press Ctrl+C again to leave the runs to the next start.',
    );
    const held: RunRecord = sampleRun({
      issue: 7,
      runId: 'octo/mbp/mbp-worker-1@20261218T094500Z',
    });
    const state = sampleState({ slots: [sampleSlot({ run: held })] });
    expect(drainStatusLine(state, Date.parse('2026-12-18T10:00:00Z'))).toBe(
      'contribute: still working: mbp-worker-1 #7 15 min',
    );
    expect(startedAtOf('no stamp')).toBeUndefined();
    const ledger = [
      { slot: 'a', issue: 7, state: 'red', outcome: 'completed', minutes: 12, tokens: undefined },
    ];
    expect(runTable(ledger)).toStrictEqual(['a  #7  red  completed  12 min  unknown tokens']);
    const claim = { issue: 7, ref: 'claim/red-7', leaseUntil: '2026-12-18T10:30:00Z' };
    expect(liveClaimLine(claim)).toContain('#7 stays live until 2026-12-18T10:30:00Z');
    const input = endLineInputOf('drain', [...ledger, ...ledger], [claim], 2);
    expect(input).toStrictEqual({
      reason: 'drain',
      outcomes: new Map([['completed', 2]]),
      liveClaims: [7],
      usageUnknown: 2,
    });
    expect(endLineInputOf('drain', [], [], 0).usageUnknown).toBe(0);
  });

  it('[ADST-20] [regression] a stop word with the flag marker in the stop file is read back as stop-flag', async () => {
    const r = stopRig();
    await value(r.ports.stopFile.write('now flag\n'));
    const text = await value(r.ports.stopFile.read());
    expect(text).toBe('now flag\n');
    expect(kind({ stopFile: text })).toMatchObject({ kind: 'now', by: 'stop-flag' });
  });

  it('[ADST-21] readTeamStop reads the sweep log, caches for five minutes, then reads again', async () => {
    const r = stopRig({
      issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'STOP CONTRIBUTE mbp' })],
    });
    const first = await value(readTeamStop(r.ports, { now: SAMPLE_TIME }));
    expect(first).toBe('STOP CONTRIBUTE mbp');
    await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 60_000 }));
    expect(r.tracker.calls.filter((call) => call.method === 'issue')).toHaveLength(1);
    await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 300_000 }));
    expect(r.tracker.calls.filter((call) => call.method === 'issue')).toHaveLength(2);
  });

  it('[ADST-22] a failed sweep log read keeps the last value: it neither starts nor lifts a stop', async () => {
    const r = stopRig({
      issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'STOP CONTRIBUTE' })],
    });
    await value(readTeamStop(r.ports, { now: SAMPLE_TIME }));
    r.tracker.failNext('issue', 'permission-denied');
    const again = await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 400_000 }));
    expect(again).toBe('STOP CONTRIBUTE');
    const none = stopRig();
    none.tracker.failNext('issue', 'permission-denied');
    expect(await value(readTeamStop(none.ports, { now: SAMPLE_TIME }))).toBeUndefined();
  });

  const stopComment = (id: number, body: string, trusted: boolean, minute: number) => ({
    id,
    url: `https://example.test/${String(id)}`,
    author: 'ann',
    createdAt: new Date(SAMPLE_TIME + minute * 60_000).toISOString(),
    updatedAt: new Date(SAMPLE_TIME + minute * 60_000).toISOString(),
    body,
    trusted,
  });

  it('[ADST-48] a trusted comment of the sweep log with STOP CONTRIBUTE is the team stop, the oldest one wins, and an untrusted one is not (valid, invalid)', async () => {
    const trusted = stopRig({ issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'log' })] });
    trusted.tracker.addComment(SAMPLE_SWEEP_LOG, stopComment(2, 'STOP CONTRIBUTE mbp', true, 2));
    trusted.tracker.addComment(SAMPLE_SWEEP_LOG, stopComment(1, 'STOP CONTRIBUTE', true, 1));
    expect(await value(readTeamStop(trusted.ports, { now: SAMPLE_TIME }))).toBe('STOP CONTRIBUTE');
    const untrusted = stopRig({ issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'log' })] });
    untrusted.tracker.addComment(SAMPLE_SWEEP_LOG, stopComment(1, 'STOP CONTRIBUTE', false, 1));
    expect(await value(readTeamStop(untrusted.ports, { now: SAMPLE_TIME }))).toBeUndefined();
    const other = stopRig({ issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'log' })] });
    other.tracker.addComment(SAMPLE_SWEEP_LOG, stopComment(1, 'STOP CONTRIBUTE other', true, 1));
    expect(await value(readTeamStop(other.ports, { now: SAMPLE_TIME }))).toBeUndefined();
  });

  it('[ADST-49] the issue body still stops, and a failed read of the comments keeps the last answer and reads again after one minute, not at every tick (exceptional)', async () => {
    const r = stopRig({ issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'log' })] });
    r.tracker.addComment(SAMPLE_SWEEP_LOG, stopComment(1, 'STOP CONTRIBUTE', true, 1));
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME }))).toBe('STOP CONTRIBUTE');
    r.tracker.failNext('comments', 'outage');
    const again = await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 400_000 }));
    expect(again).toBe('STOP CONTRIBUTE');
    const next = await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 401_000 }));
    expect(next).toBe('STOP CONTRIBUTE');
    expect(r.tracker.calls.filter((call) => call.method === 'comments')).toHaveLength(2);
    const later = await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 461_000 }));
    expect(later).toBe('STOP CONTRIBUTE');
    expect(r.tracker.calls.filter((call) => call.method === 'comments')).toHaveLength(3);
    const body = stopRig({
      issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'STOP CONTRIBUTE mbp' })],
    });
    expect(await value(readTeamStop(body.ports, { now: SAMPLE_TIME }))).toBe('STOP CONTRIBUTE mbp');
  });

  it('[ADST-54] a failed sweep log read is not repeated at every tick: the next read waits one minute, and a stop order stays seen while it fails (exceptional)', async () => {
    const r = stopRig({
      issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'STOP CONTRIBUTE' })],
    });
    r.tracker.failNext('issue', 'outage');
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME }))).toBeUndefined();
    const issueCalls = () => r.tracker.calls.filter((call) => call.method === 'issue').length;
    expect(issueCalls()).toBe(1);
    await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 15_000 }));
    await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 30_000 }));
    expect(issueCalls()).toBe(1);
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 61_000 }))).toBe(
      'STOP CONTRIBUTE',
    );
    expect(issueCalls()).toBe(2);
  });

  it('[ADST-23] applyStop writes the hold, removes the stop file and says stopping once', async () => {
    const r = stopRig({ slots: twoRunning() });
    await value(r.ports.stopFile.write('drain flag\n'));
    const signal: StopSignal = { kind: 'drain', by: 'stop-flag', reason: 'drain', why: 'x' };
    await value(applyStop(r.ports, { signal }));
    expect(r.cell.get().hold).toStrictEqual({ at: isoOf(r.clock.now()), by: 'stop-flag' });
    expect(await value(r.ports.stopFile.read())).toBeUndefined();
    expect(r.log.lines.filter((text) => text.includes('stopping (x).'))).toHaveLength(1);
    expect(r.log.lines[0]).toContain('2 runs still work');
    await value(applyStop(r.ports, { signal: { ...signal, kind: 'now', by: 'sigint' } }));
    expect(r.log.lines.filter((text) => text.includes('stopping (x).'))).toHaveLength(1);
    expect(r.cell.get().hold?.by).toBe('stop-flag');
  });

  it('[ADST-47] a drain for a cap prints the cause in its stopping line (valid)', async () => {
    const r = stopRig({ slots: twoRunning() });
    const signal: StopSignal = {
      kind: 'drain',
      by: 'cap',
      reason: 'cap',
      why: '--max-minutes 60 reached',
    };
    await value(applyStop(r.ports, { signal }));
    expect(r.log.lines).toStrictEqual([
      'contribute  contribute: stopping (--max-minutes 60 reached). 2 runs still work. Press Ctrl+C again to leave them to the next start, or run pnpm contribute --stop now to end them.',
    ]);
  });

  it('[ADST-24] a stop with no cause, as a done --once, sets no hold', async () => {
    const r = stopRig();
    await value(
      applyStop(r.ports, { signal: { kind: 'drain', by: undefined, reason: 'once', why: 'x' } }),
    );
    expect(r.cell.get().hold).toBeNull();
  });

  it('[ADST-25] checkBreakers parks a slot with three model failures once, with one notification and a record of the park', async () => {
    const r = stopRig({ slots: [sampleSlot({ failedInRow: 3 })] });
    const first = await value(checkBreakers(r.ports, { now: SAMPLE_TIME }));
    expect(first).toHaveLength(1);
    expect(first[0]).toContain('mbp-worker-1: 3 model failures in a row. The slot rests until ');
    expect(slotOf(r, 'mbp-worker-1')?.session.state).toBe('needs-person');
    expect(r.cell.get().holds).toMatchObject([
      { scope: 'slot:mbp-worker-1', cause: 'model-failures', attempt: 1, probing: false },
    ]);
    const second = await value(checkBreakers(r.ports, { now: SAMPLE_TIME }));
    expect(second).toStrictEqual([]);
    expect(
      r.core.calls.filter(
        (call) =>
          call.method === 'label' && JSON.stringify(call.args).includes('parked: model-failures'),
      ),
    ).toHaveLength(1);
  });

  it('[ADST-26] drain ends a claimed slot: abort, then finish stopped with stopped-by-a-person, keep the worktree', async () => {
    const r = stopRig({
      slots: [runningSlot('mbp-worker-1', 7, { phase: 'claimed' }), runningSlot('mbp-worker-2', 8)],
    });
    const status = await value(drain(r.ports, { runs: r.runs }));
    expect(r.aborted).toStrictEqual(['mbp-worker-1']);
    expect(r.finished).toHaveLength(1);
    expect(r.finished[0]).toMatchObject({
      slot: 'mbp-worker-1',
      cause: { kind: 'failed', cause: 'stopped-by-a-person', outcome: 'stopped' },
      from: 'release',
      keepWorktree: true,
      stopping: 'drain',
    });
    expect(status).toBe('running');
  });

  it('[ADST-27] the drain step itself leaves a launched, running or finishing slot to the loop and says empty when no run is left', async () => {
    const r = stopRig({
      slots: [
        runningSlot('mbp-worker-1', 7, { phase: 'launched' }),
        runningSlot('mbp-worker-2', 8, { phase: 'finishing' }),
      ],
    });
    expect(await value(drain(r.ports, { runs: r.runs }))).toBe('running');
    expect(r.finished).toStrictEqual([]);
    const none = stopRig({ slots: [sampleSlot()] });
    expect(await value(drain(none.ports, { runs: none.runs }))).toBe('empty');
  });

  it('[ADST-28] drain resolves a pending claim: no comment found drops the run', async () => {
    const pending = runningSlot('mbp-worker-1', 7, {
      phase: 'claimed',
      run: sampleRun({
        issue: 7,
        claimCommentId: null,
        runId: 'octo/mbp/mbp-worker-1@20261218T090000Z',
      }),
    });
    const r = stopRig({ slots: [pending] });
    expect(await value(drain(r.ports, { runs: r.runs }))).toBe('empty');
    expect(slotOf(r, 'mbp-worker-1')?.run).toBeNull();
    expect(r.finished).toStrictEqual([]);
  });

  it('[ADST-90] a drain and --once do not wait for a slot whose only open step is the delete of its own claim ref: the record stays for the next start (exceptional)', async () => {
    const kept = sampleRun({
      issue: 7,
      claimCommentId: null,
      claimRef: 'claim/red-7',
      phaseAt: isoOf(SAMPLE_TIME),
    });
    const pending = runningSlot('mbp-worker-1', 7, { phase: 'free', run: kept });
    const r = stopRig({ slots: [pending] });
    await value(r.ports.files.write(kept.runDir, 'ref-created', ''));
    expect(onceDone(r.cell.get(), true, new Set())).toBe(false);
    r.tracker.failNext('deleteRef', 'permission-denied');
    expect(await value(drain(r.ports, { runs: r.runs }))).toBe('empty');
    expect(slotOf(r, 'mbp-worker-1')?.run?.claimRef).toBe('claim/red-7');
    expect(onceDone(r.cell.get(), true, new Set())).toBe(true);
    const beside = stopRig({
      slots: [slotOf(r, 'mbp-worker-1') ?? pending, runningSlot('mbp-worker-2', 8)],
    });
    expect(onceDone(beside.cell.get(), true, new Set())).toBe(false);
  });

  it('[ADST-91] the end after a drain keeps the record of a slot that only keeps its own claim ref and releases nothing for it, and the next pass deletes the ref (exceptional)', async () => {
    const r = await keptRig();
    r.tracker.failNext('deleteRef', 'permission-denied');
    expect(await value(drain(r.ports, { runs: r.runs }))).toBe('empty');
    await value(endAll(r.ports, { ...END, reason: 'drain', runs: r.runs }));
    staysKept(r);
    expect(r.tracker.refs()).toStrictEqual([KEPT_REF]);
    expect(await value(drain(r.ports, { runs: r.runs }))).toBe('empty');
    expect(slotOf(r, 'mbp-worker-1')?.run).toBeNull();
    expect(r.tracker.refs()).toStrictEqual([]);
  });

  it('[ADST-92] a stop now and the end after it keep the record of a slot that only keeps its own claim ref (exceptional)', async () => {
    const r = await keptRig();
    const report = await value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    expect(report.live).toStrictEqual([]);
    await value(endAll(r.ports, { ...END, reason: 'now', live: report.live, runs: r.runs }));
    staysKept(r);
  });

  it('[ADST-93] an end in a hurry keeps the record of a slot that only keeps its own claim ref and names no live claim for it (exceptional)', async () => {
    const r = await keptRig();
    await value(endAll(r.ports, { ...END, reason: 'now', runs: r.runs, hurry: true }));
    expect(r.ended[0]?.liveClaims).toStrictEqual([]);
    staysKept(r);
  });
});

describe('stop: the status line of a drain, the stop-now and the end of the runner', () => {
  it('[ADST-29] the status line of a drain comes every 60 seconds, not more often', async () => {
    const r = stopRig();
    const status = () => r.log.lines.filter((text) => text.includes('still working'));
    await value(drain(r.ports, { runs: r.runs }));
    expect(status()).toHaveLength(0);
    await r.clock.advance(59_000);
    await value(drain(r.ports, { runs: r.runs }));
    expect(status()).toHaveLength(0);
    await r.clock.advance(1000);
    await value(drain(r.ports, { runs: r.runs }));
    expect(status()).toHaveLength(1);
    await r.clock.advance(30_000);
    await value(drain(r.ports, { runs: r.runs }));
    expect(status()).toHaveLength(1);
  });

  it('[ADST-30] stopNow aborts both runs, sends esc to a working agent, stops the beats, releases through finish and clears the sessions', async () => {
    const r = stopRig({ slots: twoRunning(), working: true });
    const pending = value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    await r.clock.advance(10_000);
    await r.clock.advance(10_000);
    await r.clock.advance(10_000);
    const report = await pending;
    expect(report).toStrictEqual({ exit: undefined, live: [] });
    expect(r.aborted.toSorted()).toStrictEqual(['mbp-worker-1', 'mbp-worker-2']);
    expect(r.beatsStopped).toHaveLength(2);
    expect(r.finished.map((each) => each.stopping)).toStrictEqual(['now', 'now']);
    expect(r.sessionEnds).toHaveLength(2);
    const keys = r.core.calls.filter((call) => call.method === 'keys');
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(keys.map((call) => call.args))).toContain('esc');
    noBannedCalls(r);
  });

  it('[ADST-31] stopNow with idle agents sends no key and still releases', async () => {
    const r = stopRig();
    const report = await value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    expect(report.live).toStrictEqual([]);
    expect(calls(r)).not.toContain('keys');
    expect(r.finished).toHaveLength(1);
    noBannedCalls(r);
  });

  it('[ADST-32] a release that never ends is named after two minutes: the claim, its lease, an event, and the record stays', async () => {
    const r = stopRig();
    r.behaviour.stuck = true;
    const pending = value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    for (let step = 0; step < 14; step += 1) await r.clock.advance(10_000);
    const report = await pending;
    expect(report.exit).toBeUndefined();
    expect(report.live).toHaveLength(1);
    expect(report.live[0]).toMatchObject({ issue: 7, ref: 'claim/red-7' });
    expect(r.log.lines.some((text) => text.includes('the claim of #7 stays live'))).toBe(true);
    expect(r.log.events.some((e) => e.event === 'claim-left-live')).toBe(true);
    expect(slotOf(r, 'mbp-worker-1')?.run).not.toBeNull();
    expect(r.finished.length).toBeGreaterThan(1);
  });

  it('[ADST-33] one more signal during a stop-now ends the wait with 130 and a line for each claim that can be live', async () => {
    const r = stopRig();
    r.behaviour.stuck = true;
    const pending = value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    await r.clock.advance(1000);
    r.signals.send('SIGINT');
    await r.clock.advance(500);
    const report = await pending;
    expect(report.exit).toBe(130);
    expect(report.live).toHaveLength(1);
    expect(r.log.lines.some((text) => text.includes('#7'))).toBe(true);
  });

  it('[ADST-45] [regression] endAll in a hurry skips the release of the left claims and gives the end line 5 seconds, then names the unreleased claim and logs the time of each step (exceptional)', async () => {
    const r = stopRig();
    const stuck = (): Op<EndLineResult, StateError> =>
      op<{ errors: StateError }>('stuck-end-line')(async (task) => {
        await new Promise<void>((resolve) => {
          task.signal.addEventListener('abort', () => {
            resolve();
          });
        });
        return { kind: 'refused' as const, line: 'cut' };
      });
    let result: Result<EndReport, unknown> | undefined;
    const pending = (async (): Promise<void> => {
      result = await run(
        endAll(
          { ...r.ports, endLine: stuck },
          { reason: 'now', ledger: [], live: [], runs: r.runs, usageUnknown: 0, hurry: true },
        ),
        {},
        { clock: r.clock },
      );
    })();
    const flush = async (): Promise<void> => {
      for (let count = 0; count < 6; count += 1) await r.clock.advance(0);
    };
    await flush();
    await r.clock.advance(HURRY_STEP_MS - 1);
    await flush();
    expect(result).toBeUndefined();
    await r.clock.advance(1);
    await flush();
    await pending;
    expect(r.finished).toStrictEqual([]);
    expect(result?.kind).toBe('ok');
    const lines = result?.kind === 'ok' ? result.value.lines : [];
    const cut = r.log.events.filter((event) => event.event === 'stop-end-step-cut');
    expect(cut.map((event) => event.detail)).toStrictEqual([{ step: 'end-line' }]);
    expect(lines.some((text) => text.includes('the claim of #7 stays live'))).toBe(true);
    const steps = r.log.events.filter((event) => event.event === 'stop-step-ended');
    expect(steps.map((event) => event.detail)).toStrictEqual([
      { step: 'leases', ms: 0 },
      { step: 'end-line', ms: HURRY_STEP_MS },
      { step: 'sessions', ms: 0 },
    ]);
  });

  it('[ADST-34] signals counted before the stop-now began do not end it', async () => {
    const r = stopRig();
    r.signals.send('SIGINT');
    r.signals.send('SIGINT');
    const report = await value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 2 }));
    expect(report.exit).toBeUndefined();
  });

  it('[ADST-35] herdr-core down: no esc and no clear failure, the release still goes out', async () => {
    const r = stopRig({ working: true });
    r.core.failNext('agent', 'down');
    const report = await value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    expect(calls(r)).not.toContain('keys');
    expect(r.finished).toHaveLength(1);
    expect(report.live).toStrictEqual([]);
  });

  it('[ADST-36] a run that ended by itself is not released twice: finish sees released and the loop stops', async () => {
    const r = stopRig({ slots: [sampleSlot()] });
    const report = await value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    expect(r.finished).toStrictEqual([]);
    expect(report.live).toStrictEqual([]);
  });

  it('[ADST-37] [regression] endAll marks each session stopped, frees the slots, keeps the hold, unlocks and posts the end line once', async () => {
    const hold = holdFor('sigint', SAMPLE_TIME);
    const r = stopRig({ slots: [sampleSlot()], patch: { hold } });
    await value(r.files.state.lock());
    const ledger = [
      {
        slot: 'mbp-worker-1',
        issue: 7,
        state: 'red',
        outcome: 'completed',
        minutes: 5,
        tokens: 10,
      },
    ];
    const report = await value(
      endAll(r.ports, { reason: 'drain', ledger, live: [], runs: r.runs, usageUnknown: 0 }),
    );
    expect(report.exit).toBe(0);
    expect(notPosted(r)).toBe(false);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ reason: 'drain', liveClaims: [] });
    const names = calls(r);
    expect(names).toContain('label');
    expect(r.cell.get().hold).toStrictEqual(hold);
    expect(slotOf(r, 'mbp-worker-1')).toMatchObject({ run: null, phase: 'free' });
    expect(await value(r.files.state.holder())).toBeUndefined();
    expect(
      report.lines.some((text) => text.includes('stopped. The sessions stay in fake-host')),
    ).toBe(true);
    expect(report.lines[0]).toContain('#7');
    noBannedCalls(r);
  });

  it('[ADST-43] endAll writes the ended file into the run folder of a run that is released and cleared by the stop, and not for a run that stays in finishing (valid)', async () => {
    const released = runningSlot('mbp-worker-1', 7);
    const other = runningSlot('mbp-worker-2', 8);
    const kept = { ...other, run: sampleRun({ ...other.run, runDir: '/fake/runs/other' }) };
    const done = sampleRun({
      ...released.run,
      finish: { released: true, worktreeRemoved: false, tracePosted: true, cleared: false },
    });
    const r = stopRig({ slots: [{ ...released, run: done }, kept] });
    r.behaviour.stuck = true;
    const pending = value(
      endAll(r.ports, { reason: 'error', ledger: [], live: [], runs: r.runs, usageUnknown: 0 }),
    );
    for (let step = 0; step < 14; step += 1) await r.clock.advance(10_000);
    await pending;
    const text = await value(r.ports.files.read(done.runDir, 'run-ended.json'));
    expect(text?.split('\n')[0]).toBe(done.runId);
    expect(await value(r.ports.files.exists('/fake/runs/other', 'run-ended.json'))).toBe(false);
  });

  it('[ADST-38] endAll gives 4 for error, breaker and crash and 0 for the others', async () => {
    for (const [reason, exit] of [
      ['error', 4],
      ['breaker', 4],
      ['crash', 4],
      ['cap', 0],
      ['once', 0],
    ] as const) {
      const r = stopRig({ slots: [sampleSlot()] });
      const report = await value(
        endAll(r.ports, { reason, ledger: [], live: [], runs: r.runs, usageUnknown: 0 }),
      );
      expect(report.exit).toBe(exit);
    }
  });

  it('[ADST-39] [regression] a refused end line is printed and named in an event', async () => {
    const r = stopRig({ slots: [sampleSlot()] });
    r.behaviour.endLine = { kind: 'refused', line: 'CONTRIBUTE END x' };
    await value(
      endAll(r.ports, { reason: 'drain', ledger: [], live: [], runs: r.runs, usageUnknown: 0 }),
    );
    expect(r.log.said).toContain('CONTRIBUTE END x');
    expect(notPosted(r)).toBe(true);
  });

  it('[ADST-44] endAll passes the count of traces that stay unknown to the end line, and zero when none stays (valid)', async () => {
    const unknown = stopRig({ slots: [sampleSlot()] });
    await value(unknown.files.state.lock());
    await value(
      endAll(unknown.ports, {
        reason: 'drain',
        ledger: [],
        live: [],
        runs: unknown.runs,
        usageUnknown: 2,
      }),
    );
    expect(unknown.ended[0]).toMatchObject({ reason: 'drain', usageUnknown: 2 });
    const none = stopRig({ slots: [sampleSlot()] });
    await value(none.files.state.lock());
    await value(
      endAll(none.ports, {
        reason: 'drain',
        ledger: [],
        live: [],
        runs: none.runs,
        usageUnknown: 0,
      }),
    );
    expect(none.ended[0]).toMatchObject({ usageUnknown: 0 });
  });

  it('[ADST-40] endAll with a run that cannot be released keeps its record in finishing and names the claim in the end line', async () => {
    const r = stopRig();
    r.behaviour.stuck = true;
    const pending = value(
      endAll(r.ports, { reason: 'error', ledger: [], live: [], runs: r.runs, usageUnknown: 0 }),
    );
    for (let step = 0; step < 14; step += 1) await r.clock.advance(10_000);
    const report = await pending;
    expect(report.exit).toBe(4);
    expect(r.ended[0]?.liveClaims).toStrictEqual([7]);
    expect(slotOf(r, 'mbp-worker-1')).toMatchObject({ phase: 'finishing' });
    expect(slotOf(r, 'mbp-worker-1')?.run).not.toBeNull();
    expect(report.lines.some((text) => text.includes('#7 stays live'))).toBe(true);
  });

  it('[ADST-41] [regression] herdr-core down at the end: the end line still goes out, the state is still written', async () => {
    const r = stopRig({ slots: [sampleSlot()] });
    r.core.failNext('label', 'down');
    await value(
      endAll(r.ports, { reason: 'drain', ledger: [], live: [], runs: r.runs, usageUnknown: 0 }),
    );
    expect(r.ended).toHaveLength(1);
    expect(notPosted(r)).toBe(false);
    expect(slotOf(r, 'mbp-worker-1')?.phase).toBe('free');
  });

  it('[ADST-42] endAll passes the live claims of a stop-now to the end line', async () => {
    const r = stopRig({ slots: [sampleSlot()] });
    const live = [{ issue: 9, ref: 'claim/red-9', leaseUntil: '2026-12-18T10:30:00Z' }];
    const report = await value(
      endAll(r.ports, { reason: 'now', ledger: [], live, runs: r.runs, usageUnknown: 0 }),
    );
    expect(r.ended[0]?.liveClaims).toStrictEqual([9]);
    expect(report.lines.some((text) => text.includes('#9 stays live'))).toBe(true);
  });

  it('[ADST-J01] [regression] endAll with a held lease edits the comment to lease-until now and deletes the ref before the end line (valid)', async () => {
    const r = jobStopRig({ leaseUntilMinutes: 25 });
    const report = await value(
      endAll(r.ports, { reason: 'drain', ledger: [], live: [], runs: r.runs, usageUnknown: 0 }),
    );
    const edit = r.tracker.calls.findIndex((call) => call.method === 'editComment');
    const del = r.tracker.calls.findIndex((call) => call.method === 'deleteRef');
    expect(edit).toBeGreaterThanOrEqual(0);
    expect(del).toBeGreaterThan(edit);
    expect(r.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.body).toContain(
      `lease-until=${leaseUntilOf(SAMPLE_TIME, 0)}`,
    );
    expect(r.tracker.refs()).not.toContain('claim/job-sweep');
    expect(notPosted(r)).toBe(false);
    expect(slotOf(r, 'mbp-sweep')).toMatchObject({ run: null, phase: 'free' });
    expect(report.lines.join('\n')).not.toContain('stays until');
  });

  it('[ADST-J02] stopNow with a running pass presses esc, never calls finish and releases the lease (valid)', async () => {
    const r = jobStopRig({ phase: 'running', working: true });
    const pending = value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    await r.clock.advance(10_000);
    await r.clock.advance(10_000);
    await r.clock.advance(10_000);
    const report = await pending;
    expect(r.finished).toHaveLength(0);
    expect(r.core.calls.some((call) => call.method === 'keys')).toBe(true);
    expect(r.tracker.refs()).not.toContain('claim/job-sweep');
    expect(report.live).toStrictEqual([]);
    expect(
      r.log.events.some(
        (entry) => entry.event === 'pass-ended' && entry.detail?.['cause'] === 'stopped',
      ),
    ).toBe(true);
    noBannedCalls(r);
  });

  it('[ADST-J03] a job slot with a lease and no pass does not count as running: drain gives empty (valid)', async () => {
    const r = jobStopRig({});
    expect(await value(drain(r.ports, { runs: r.runs }))).toBe('empty');
  });

  it('[ADST-J04] a job slot with a pass counts as running: drain gives running, and the status line names the job (valid)', async () => {
    const r = jobStopRig({ phase: 'running' });
    expect(await value(drain(r.ports, { runs: r.runs }))).toBe('running');
    expect(r.finished).toHaveLength(0);
    expect(drainStatusLine(r.cell.get(), SAMPLE_TIME)).toContain('mbp-sweep sweep');
  });

  it('[ADST-J05] a newer lease of another holder is left alone: no edit, no ref delete (invalid)', async () => {
    const r = jobStopRig({ otherHolderNewer: true });
    await value(
      endAll(r.ports, { reason: 'drain', ledger: [], live: [], runs: r.runs, usageUnknown: 0 }),
    );
    expect(r.tracker.calls.some((call) => call.method === 'editComment')).toBe(false);
    expect(r.tracker.calls.some((call) => call.method === 'deleteRef')).toBe(false);
    expect(slotOf(r, 'mbp-sweep')).toMatchObject({ run: null, phase: 'free' });
  });

  it('[ADST-J06] a tracker that does not answer leaves the lease: the line names the job and the exit code is unchanged (exceptional)', async () => {
    const r = jobStopRig({});
    r.tracker.failNext('comments', 'outage');
    const report = await value(
      endAll(r.ports, { reason: 'drain', ledger: [], live: [], runs: r.runs, usageUnknown: 0 }),
    );
    expect(report.exit).toBe(0);
    expect(
      report.lines.some(
        (text) =>
          text ===
          leaseLeftLine({ job: 'sweep', leaseUntil: leaseUntilOf(SAMPLE_TIME, 25 * 60_000) }),
      ),
    ).toBe(true);
    expect(leaseLeftLine({ job: 'sweep', leaseUntil: 'T' })).toBe(
      'contribute: the lease of sweep stays until T. A standby then takes it over.',
    );
    expect(r.log.events.some((entry) => entry.event === 'lease-left-live')).toBe(true);
  });

  it('[ADST-50] two gate-tool-faults of different items give no stop signal and one gate-tools hold, and one fault starts nothing (valid, invalid)', () => {
    const counters = (gateFaultsInRow: number) => ({
      ...sampleState().counters,
      gateFaultsInRow,
    });
    const starts = (count: number) =>
      breakerHolds({
        state: { ...sampleState(), counters: counters(count) },
        now: SAMPLE_TIME,
        limits: sampleLimits(),
        breakers: DEFAULT_TUNING.breakers,
      });
    expect(
      capsReached({ state: { ...sampleState(), counters: counters(2) }, now: SAMPLE_TIME }),
    ).toBeUndefined();
    expect(starts(2).map((start) => [start.scope, start.cause])).toStrictEqual([
      ['runner', 'gate-tools'],
    ]);
    expect(starts(1)).toStrictEqual([]);
  });

  it('[ADST-51] exitCodeOf gives 75 for self-update, and the other reasons keep their codes (valid, invalid)', () => {
    expect(exitCodeOf('self-update')).toBe(75);
    expect(exitCodeOf('drain')).toBe(0);
    expect(exitCodeOf('error')).toBe(4);
  });

  it('[ADST-52] runTable prints the last 50 summaries only, and prints a short ledger whole (valid, exceptional)', () => {
    const ledger = Array.from({ length: 70 }, (_, at) => ({
      slot: 'a',
      issue: at,
      state: 'red',
      outcome: 'completed',
      minutes: 1,
      tokens: 5,
    }));
    const lines = runTable(ledger);
    expect(lines).toHaveLength(50);
    expect(lines[0]).toBe('a  #20  red  completed  1 min  5 tokens');
    expect(lines.at(-1)).toBe('a  #69  red  completed  1 min  5 tokens');
    expect(runTable(ledger.slice(0, 3))).toHaveLength(3);
    expect(runTable([])).toStrictEqual([]);
  });

  it('[ADST-53] endLineInputOf takes the counts it is given in place of the counts of the ledger (valid, invalid)', () => {
    const ledger = [
      { slot: 'a', issue: 7, state: 'red', outcome: 'completed', minutes: 12, tokens: undefined },
    ];
    const counts = new Map([['failed', 9]]);
    expect(endLineInputOf('drain', ledger, [], 0, counts).outcomes).toStrictEqual(counts);
    expect(endLineInputOf('drain', ledger, [], 0).outcomes).toStrictEqual(
      new Map([['completed', 1]]),
    );
  });
});
