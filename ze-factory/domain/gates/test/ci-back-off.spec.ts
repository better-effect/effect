import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { GateAnswer, GateExecutor } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { backOffExecutor, isBackedOff, newCiBackOff } from '../src/ci-back-off.ts';
import { ISSUE, askOf, movingClock } from './support/ci-bench.ts';

const MINUTES = 30;
const BACK_OFF_MS = MINUTES * 60_000;
const QUEUED: GateAnswer = { kind: 'fallback', why: 'the workflow run is late', queued: true };
const LOST: GateAnswer = { kind: 'fallback', why: 'the gate branch was not pushed: x' };
const RAN: GateAnswer = { kind: 'ran', code: 1, log: 'red', runId: 41, source: 'started' };
const NOT_ASKED: GateAnswer = { kind: 'not-asked' };

function rigOf(answers: readonly (GateAnswer | Error)[], waitMs = 0) {
  const clock = movingClock();
  const log = fakeLog();
  const state = newCiBackOff();
  const calls: string[] = [];
  const ci: GateExecutor = {
    run: () =>
      op('ci-run')(async (ctx) => {
        const answer = answers[calls.length] ?? NOT_ASKED;
        calls.push('run');
        await ctx.sleep(waitMs);
        if (answer instanceof Error) return panic(answer);
        return answer;
      }),
    close: ({ issue }) =>
      op('ci-close')(async () => {
        calls.push(`close ${String(issue)}`);
        return Promise.resolve();
      }),
  };
  const executor = backOffExecutor({ ci, state, minutes: MINUTES, log });
  const asked = async (): Promise<unknown> => {
    const done = await run(executor.run(askOf()), {}, { clock });
    return done.kind === 'ok' ? done.value : done.kind;
  };
  const names = (): readonly string[] => log.events.map(({ event }) => event);
  return { clock, log, state, calls, executor, asked, names };
}

describe('the back-off of CI: unit tests generated from this BDD description: Given gates that go to GitHub, When one of them found no machine in time, Then the next gates stay on this machine for the set time (CBK-01), one gate then tries CI and its answer opens CI again (CBK-02) or starts the time again (CBK-03), only one gate tries at a time (CBK-04), a try that says nothing about machines or that breaks leaves the next gate to try (CBK-05), and another cause of a fallback keeps CI open (CBK-06)', () => {
  it('[CBK-01] a gate that found no machine keeps the next gates on this machine for the set time, and the end of an item still reaches CI (valid)', async () => {
    const { clock, log, state, calls, executor, asked } = rigOf([QUEUED]);
    expect(isBackedOff(state, clock.now())).toBe(false);
    expect(await asked()).toStrictEqual(QUEUED);
    expect(isBackedOff(state, clock.now())).toBe(true);
    await clock.sleep(BACK_OFF_MS - 1);
    expect(await asked()).toStrictEqual(NOT_ASKED);
    await run(executor.close({ stage: 'green', issue: ISSUE }));
    expect(calls).toStrictEqual(['run', `close ${String(ISSUE)}`]);
    expect(log.events).toStrictEqual([
      {
        event: 'gate-remote-backed-off',
        detail: { issue: ISSUE, gate: 'lint-types', minutes: MINUTES, why: QUEUED.why },
      },
    ]);
  });

  it('[CBK-02] after the set time one gate tries CI, and an answer, also a red one, opens CI again (valid)', async () => {
    const { clock, calls, state, asked, names } = rigOf([QUEUED, RAN, RAN]);
    await asked();
    await clock.sleep(BACK_OFF_MS);
    expect(await asked()).toStrictEqual(RAN);
    expect(isBackedOff(state, clock.now())).toBe(false);
    expect(await asked()).toStrictEqual(RAN);
    expect(calls).toHaveLength(3);
    expect(names()).toStrictEqual(['gate-remote-backed-off', 'gate-remote-resumed']);
  });

  it('[CBK-03] a try that finds no machine starts the set time again (invalid)', async () => {
    const { clock, calls, asked, names } = rigOf([QUEUED, QUEUED]);
    await asked();
    await clock.sleep(BACK_OFF_MS);
    expect(await asked()).toStrictEqual(QUEUED);
    await clock.sleep(BACK_OFF_MS - 1);
    expect(await asked()).toStrictEqual(NOT_ASKED);
    expect(calls).toHaveLength(2);
    expect(names()).toStrictEqual(['gate-remote-backed-off', 'gate-remote-backed-off']);
  });

  it('[CBK-04] while one gate tries CI another gate stays on this machine, and gates that were sent together open one back-off (valid)', async () => {
    const { clock, calls, asked, names } = rigOf([QUEUED, QUEUED, RAN], 10);
    await Promise.all([asked(), asked()]);
    expect(names()).toStrictEqual(['gate-remote-backed-off']);
    await clock.sleep(BACK_OFF_MS);
    expect(await Promise.all([asked(), asked()])).toStrictEqual([RAN, NOT_ASKED]);
    expect(calls).toHaveLength(3);
  });

  it('[CBK-05] a try that is not about machines, or that breaks, leaves the next gate to try (invalid, exceptional)', async () => {
    const { clock, calls, asked, names } = rigOf([QUEUED, LOST, new Error('broken'), RAN]);
    await asked();
    await clock.sleep(BACK_OFF_MS);
    expect(await asked()).toStrictEqual(LOST);
    expect(await asked()).toBe('defect');
    expect(await asked()).toStrictEqual(RAN);
    expect(calls).toHaveLength(4);
    expect(names()).toStrictEqual(['gate-remote-backed-off', 'gate-remote-resumed']);
  });

  it('[CBK-06] another cause of a fallback and an answer keep CI open with no event (valid, invalid)', async () => {
    const { calls, asked, names } = rigOf([LOST, RAN, NOT_ASKED, RAN]);
    for (const answer of [LOST, RAN, NOT_ASKED, RAN]) expect(await asked()).toStrictEqual(answer);
    expect(calls).toHaveLength(4);
    expect(names()).toStrictEqual([]);
  });
});
