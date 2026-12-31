import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import { RUN_FILES, StateError, TICK_MS } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { holdsOf, patchSlot } from '@better-effect/zf-state';
import type { FinishRequest } from '../src/steps.ts';
import type { TestDeps } from './support/context.ts';
import { SECOND, WATCH_MEMORY, build, drive, endsOnce } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const RUN = sampleRun();

function stepOf(
  event: { readonly detail?: Readonly<Record<string, unknown>> } | undefined,
): string {
  const step = event?.detail?.['step'];
  return typeof step === 'string' ? step : '';
}

function holdOf(parts: TestDeps) {
  return parts.cell.get().holds?.find((record) => record.cause === 'state-unwritable');
}

const running = sampleSlot({ phase: 'running', run: RUN });

function broken(message: string) {
  return op<{ errors: StateError }>('finish-broken')(async (task) =>
    Promise.resolve(task.fail(new StateError({ message, file: 'x', problems: [message] }))),
  );
}

describe('loop fault: unit tests generated from this BDD description: Given a task of one slot that fails, When the state file can be written, Then that run ends as failed with the cause defect, a second fault of the run frees the slot and names the live claim, the other slots go on, and only a state file that cannot be written ends the runner', () => {
  it('[ADLP-32] a slot task that fails with a StateError finishes that run with the cause defect, and the runner and the other slot go on (exceptional)', async () => {
    const requests: FinishRequest[] = [];
    const parts: TestDeps = build(
      {
        watchSlot: endsOnce(),
        finishRun: (request) => {
          requests.push(request);
          if (requests.length === 1) return broken('disk is full');
          return op<{ errors: StateError }>('finish-and-free')(async (task) => {
            await task.use(
              patchSlot(parts.cell, request.slot, (slot) => ({
                ...slot,
                phase: 'free',
                run: null,
              })),
            );
            return { kind: 'no-run' as const };
          });
        },
      },
      sampleState({
        slots: [
          running,
          sampleSlot({ ...running, slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' }),
        ],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => requests.length >= 2)).toBe(true);
    expect(requests.map((request) => request.cause)).toStrictEqual([
      undefined,
      'defect: disk is full',
    ]);
    expect(driven.end()).toBeUndefined();
    const watched = parts.steps.calls.filter((call) => call === 'watchSlot').length;
    await driven.tick();
    expect(parts.steps.calls.filter((call) => call === 'watchSlot').length).toBeGreaterThan(
      watched,
    );
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
    expect(driven.end()?.reason).not.toBe('error');
  });

  it('[ADLP-33] a slot fault while the state file cannot be written starts the hold state-unwritable and the runner goes on (exceptional)', async () => {
    const parts: TestDeps = build(
      {
        watchSlot: endsOnce(),
        finishRun: () =>
          op<{ errors: StateError }>('finish-unwritable')(async (task) => {
            parts.files.failAllWrites(true);
            await task.use(parts.cell.update((state) => ({ ...state })));
            return task.fail(new StateError({ message: 'disk is full', file: 'x', problems: [] }));
          }),
      },
      sampleState({ slots: [running] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => holdOf(parts) !== undefined, 12)).toBe(true);
    expect(holdOf(parts)?.evidence).toContain('state');
    expect(driven.end()).toBeUndefined();
    parts.files.failAllWrites(false);
    expect(parts.steps.calls).not.toContain('stopNow');
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
    expect(driven.end()?.reason).not.toBe('error');
  });

  it('[ADHD-60] the probe of the hold state-unwritable writes the state and lifts the hold when the write works (valid)', async () => {
    const parts: TestDeps = build({}, sampleState({ slots: [sampleSlot()] }));
    const driven = drive(parts);
    await driven.until(() => false, 2);
    parts.files.failNextWrite();
    await run(
      parts.cell.update((state) => ({ ...state, counters: { ...state.counters, runs: 9 } })),
      {},
    );
    expect(parts.cell.health().kind).toBe('unwritten');
    expect(await driven.until(() => holdOf(parts) !== undefined, 6)).toBe(true);
    expect(await driven.until(() => holdOf(parts) === undefined, 12)).toBe(true);
    expect(parts.cell.health().kind).toBe('ok');
    expect(parts.files.written.at(-1)?.counters.runs).toBe(9);
    const lifted = parts.log.events.filter((event) => event.event === 'hold-lifted');
    expect(lifted.map((event) => event.detail?.['cause'])).toContain('state-unwritable');
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADHD-61] while the state stays unwritable no claim is made and the probe fails with a longer wait (invalid)', async () => {
    const claims: number[] = [];
    const parts: TestDeps = build(
      {
        claimForFreeSlots: () => {
          claims.push(1);
          return done({
            claimed: [],
            idle: [],
            resumed: [],
            boardFailure: undefined,
            fatal: undefined,
          });
        },
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    await driven.until(() => false, 2);
    const written = parts.files.written.length;
    parts.files.failAllWrites(true);
    await run(
      parts.cell.update((state) => ({ ...state, login: 'other' })),
      {},
    );
    expect(await driven.until(() => holdOf(parts) !== undefined, 6)).toBe(true);
    const seen = claims.length;
    expect(await driven.until(() => (holdOf(parts)?.attempt ?? 0) >= 2, 20)).toBe(true);
    expect(claims).toHaveLength(seen);
    expect(parts.files.written).toHaveLength(written);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADHD-62] a step of the tick that fails is named in tick-step-failed and the loop sleeps four ticks after three failures in a row (exceptional)', async () => {
    const asked: number[] = [];
    const parts: TestDeps = build(
      {
        readTeamStop: () => {
          asked.push(parts.clock.now());
          return asked.length === 1 ? done(undefined) : panic(new Error('the read broke'));
        },
      },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => asked.length >= 6, 30)).toBe(true);
    const failures = parts.log.events.filter((event) => event.event === 'tick-step-failed');
    expect(failures.map((event) => event.detail?.['inRow']).slice(0, 4)).toStrictEqual([
      1, 2, 3, 4,
    ]);
    const gaps = asked.slice(1).map((at, index) => at - (asked[index] ?? 0));
    expect(gaps.slice(1, 3)).toStrictEqual([TICK_MS, TICK_MS]);
    expect(gaps[3]).toBe(4 * TICK_MS);
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined, 60);
  });

  it('[ADHD-63] a defect of the self-update hook is named in tick-step-failed, the loop goes on and a stop still ends it (exceptional)', async () => {
    const parts: TestDeps = build(
      { selfUpdateDue: () => panic(new Error('the update broke')) },
      sampleState({ slots: [sampleSlot()] }),
    );
    const driven = drive(parts);
    await driven.until(() => false, 3);
    const failures = parts.log.events.filter((event) => event.event === 'tick-step-failed');
    expect(failures.length).toBeGreaterThan(0);
    expect(stepOf(failures[0])).toContain('self-update');
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(driven.end()?.reason).not.toBe('error');
  });

  it('[ADLP-34] a second fault of the same run frees the slot, parks it with the cause run-defect, writes the ended file and names the live claim (exceptional)', async () => {
    const parts: TestDeps = build(
      {
        watchSlot: () => done({ kind: 'turn-ended' as const, memory: WATCH_MEMORY }),
        finishRun: () => broken('disk is full'),
      },
      sampleState({ slots: [running] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => parts.cell.get().slots[0]?.run === null)).toBe(true);
    const slot = parts.cell.get().slots[0];
    expect(slot?.phase).toBe('free');
    expect(slot?.session.state).toBe('needs-person');
    const parked = holdsOf(parts.cell.get()).find((record) => record.cause === 'run-defect');
    expect(parked).toMatchObject({ scope: 'slot:mbp-worker-1', probing: false });
    expect(parts.files.runFiles()[`${RUN.runDir}/${RUN_FILES.ended}`]).toContain(RUN.runId);
    const issue = String(RUN.issue);
    expect(parts.log.warnings).toContain(
      `mbp-worker-1: the run of #${issue} failed twice inside the runner. The slot rests until ${parked?.nextProbeAt ?? ''}. The claim of #${issue} stays live until ${RUN.leaseUntil}.`,
    );
    expect(parts.log.events.some((event) => event.event === 'slot-abandoned')).toBe(true);
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});
