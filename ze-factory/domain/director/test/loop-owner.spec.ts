import { describe, expect, it } from '@rstest/core';
import type { BeatEnd, BeatHandle } from '@better-effect/zf-claims';
import { map } from '@better-effect/core';
import { op, run } from '@better-effect/kernel';
import { RUN_FILES, isDirectorSideCause } from '@better-effect/zf-model';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { FinishRequest, Steps } from '../src/steps.ts';
import { SECOND, build, drive, endsOnce, twoSlots } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const slotAt = (phase: SlotRecord['phase'], patch: Partial<SlotRecord> = {}): SlotRecord =>
  sampleSlot({ phase, run: sampleRun(), ...patch });

interface BeatLog {
  readonly order: string[];
  readonly ends: ((end: BeatEnd) => void)[];
  readonly starts: () => number;
  readonly steps: Pick<Steps, 'startBeat'>;
}

function beatLog(): BeatLog {
  const order: string[] = [];
  const ends: ((end: BeatEnd) => void)[] = [];
  let starts = 0;
  return {
    order,
    ends,
    starts: () => starts,
    steps: {
      startBeat: ({ onEnd }) => {
        starts += 1;
        order.push('startBeat');
        ends.push(onEnd);
        const handle: BeatHandle = {
          beatNow: () => {
            order.push('beatNow');
            return done({ kind: 'unknown', failures: 1 } as const);
          },
          ownership: () => 'unknown',
          stop: () => undefined,
        };
        return handle;
      },
    },
  };
}

const GIVE_UP: BeatEnd = { kind: 'ownership-unknown', why: 'ownership-unknown: unrecognized' };

describe('loop owner: unit tests generated from this BDD description: Given a run in claimed, ordered, launched or running that has no beat, When its slot task starts, Then the loop starts a beat whose first read decides, and a beat that gives up (a class that is not outage or rate-limited) ends the run as failed with a director-side cause; When the run already wrote its result.json, Then the loop goes to the finish from the result and does not end the run as failed', () => {
  it('[ADLP-28] a run that recovery left with unread markers gets a beat at its first task, and its first read decides before the order is sent (exceptional)', async () => {
    const log = beatLog();
    const state = sampleState({ slots: [slotAt('ordered')] });
    const owned = build(
      {
        ...log.steps,
        sendOrder: () => {
          log.order.push('sendOrder');
          return done({ kind: 'waiting' as const, why: 'ownership unknown' });
        },
      },
      state,
    );
    const driven = drive(owned);
    expect(await driven.until(() => log.order.includes('sendOrder'))).toBe(true);
    expect(log.starts()).toBe(1);
    expect(log.order.slice(0, 3)).toStrictEqual(['startBeat', 'beatNow', 'sendOrder']);
    owned.signals.send('SIGINT');
    owned.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-29] a run that resolvePending moved to claimed gets a beat before its prepare (exceptional)', async () => {
    const log = beatLog();
    const parts = build(
      {
        ...log.steps,
        prepareOrder: () => {
          log.order.push('prepareOrder');
          return done({ kind: 'stopped' as const, worktree: undefined });
        },
      },
      sampleState({ slots: [slotAt('claimed')] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => log.order.includes('prepareOrder'))).toBe(true);
    expect(log.order.slice(0, 3)).toStrictEqual(['startBeat', 'beatNow', 'prepareOrder']);
    expect(log.starts()).toBe(1);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-30] a beat that gives up in phase ordered ends the run as failed with ownership-unknown: unrecognized, and the other slot keeps working (exceptional)', async () => {
    const log = beatLog();
    const requests: FinishRequest[] = [];
    const parts = build(
      {
        ...log.steps,
        sendOrder: () => done({ kind: 'waiting' as const, why: 'ownership unknown' }),
        finishRun: (request) => {
          requests.push(request);
          return done({ kind: 'no-run' as const });
        },
      },
      sampleState({
        slots: [
          slotAt('ordered'),
          slotAt('running', { slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' }),
        ],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => log.ends.length >= 1)).toBe(true);
    log.ends[0]?.(GIVE_UP);
    expect(await driven.until(() => requests.length > 0)).toBe(true);
    expect(requests[0]).toMatchObject({
      slot: 'mbp-worker-1',
      from: 'release',
      outcome: 'failed',
      cause: 'ownership-unknown: unrecognized',
    });
    expect(isDirectorSideCause(requests[0]?.cause)).toBe(true);
    const watched = parts.steps.calls.filter((call) => call === 'watchSlot').length;
    await driven.tick();
    expect(parts.steps.calls.filter((call) => call === 'watchSlot').length).toBeGreaterThan(
      watched,
    );
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-31] a beat that gives up in phase running ends the run the same way, and the order is never sent again (exceptional)', async () => {
    const log = beatLog();
    const requests: FinishRequest[] = [];
    let sends = 0;
    const parts = build(
      {
        ...log.steps,
        sendOrder: () => {
          sends += 1;
          return done({ kind: 'waiting' as const, why: 'no' });
        },
        finishRun: (request) => {
          requests.push(request);
          return done({ kind: 'no-run' as const });
        },
      },
      twoSlots({ phase: 'running', run: sampleRun() }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => log.ends.length >= 2)).toBe(true);
    log.ends[0]?.(GIVE_UP);
    expect(await driven.until(() => requests.length > 0)).toBe(true);
    expect(requests.map((request) => request.cause)).toStrictEqual([
      'ownership-unknown: unrecognized',
    ]);
    expect(sends).toBe(0);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-31B] [regression] a beat that gives up on a running run with a written result.json goes to finish from the result, and the run is not ended failed (exceptional)', async () => {
    const log = beatLog();
    const requests: FinishRequest[] = [];
    const parts = build(
      {
        ...log.steps,
        finishRun: (request) => {
          requests.push(request);
          return done({ kind: 'wait' as const, why: 'ownership-unknown: unrecognized' });
        },
      },
      sampleState({ slots: [slotAt('running')] }),
    );
    await run(parts.files.runs.write(sampleRun().runDir, RUN_FILES.result, '{}'));
    const driven = drive(parts);
    expect(await driven.until(() => log.ends.length >= 1)).toBe(true);
    log.ends[0]?.(GIVE_UP);
    expect(await driven.until(() => requests.length > 0)).toBe(true);
    expect(requests[0]).toMatchObject({ slot: 'mbp-worker-1', from: 'result' });
    expect(requests[0]?.outcome).toBeUndefined();
    expect(requests[0]?.cause).toBeUndefined();
    expect(parts.log.events.find((event) => event.event === 'result-kept')).toMatchObject({
      detail: { cause: 'ownership-unknown: unrecognized' },
    });
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-31C] [regression] a kept result whose finish sends a follow-up drops the dead beat: the next task starts a new beat and the run is not ended failed (exceptional)', async () => {
    const log = beatLog();
    const requests: FinishRequest[] = [];
    const held = sampleRun();
    const parts = build(
      {
        ...log.steps,
        finishRun: (request) => {
          requests.push(request);
          if (request.from !== 'result') return done({ kind: 'no-run' as const });
          return map(
            parts.files.runs.rename(held.runDir, RUN_FILES.result, 'result-1.json'),
            () => ({
              kind: 'follow-up' as const,
              followUp: { kind: 'gate' as const, runId: held.runId, round: 1, file: '/f' },
            }),
          );
        },
      },
      sampleState({ slots: [slotAt('running')] }),
    );
    await run(parts.files.runs.write(held.runDir, RUN_FILES.result, '{}'));
    const driven = drive(parts);
    expect(await driven.until(() => log.ends.length >= 1)).toBe(true);
    log.ends[0]?.(GIVE_UP);
    expect(await driven.until(() => requests.length > 0)).toBe(true);
    expect(await driven.until(() => log.starts() >= 2)).toBe(true);
    for (let count = 0; count < 3; count += 1) await driven.tick();
    expect(requests.map((request) => request.from)).toStrictEqual(['result']);
  });

  it('[ADLP-31D] a finishing slot whose finish waits runs the finish again at the next tick when its beat reads the owner again, logs finish-woken once, and then waits its full time (valid, invalid)', async () => {
    const beat: { status: ReturnType<BeatHandle['ownership']> } = { status: 'unknown' };
    const requests: FinishRequest[] = [];
    const parts = build(
      {
        startBeat: () => ({
          beatNow: () => done({ kind: 'unknown', failures: 1 } as const),
          ownership: () => beat.status,
          stop: () => undefined,
        }),
        watchSlot: endsOnce(),
        finishRun: (request) =>
          op<{ errors: StateError }>('test-finish-waits')(async (ctx) => {
            requests.push(request);
            await ctx.use(
              patchSlot(parts.cell, request.slot, (record) => ({ ...record, phase: 'finishing' })),
            );
            return { kind: 'wait', why: 'ownership-unknown: outage' };
          }),
      },
      sampleState({ slots: [slotAt('running')] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => requests.length >= 2)).toBe(true);
    expect(await driven.until(() => requests.length >= 3, 2)).toBe(false);
    beat.status = 'verified';
    expect(await driven.until(() => requests.length >= 3, 1)).toBe(true);
    expect(await driven.until(() => requests.length >= 4, 3)).toBe(false);
    const woken = parts.log.events.filter((event) => event.event === 'finish-woken');
    expect(woken).toHaveLength(1);
    expect(woken[0]).toMatchObject({ slot: 'mbp-worker-1', detail: { owner: 'own' } });
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});
