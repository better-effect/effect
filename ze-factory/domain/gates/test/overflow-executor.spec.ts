import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { GateAsk, GateExecutor } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { overflowExecutor } from '../src/overflow-executor.ts';

const ASK: GateAsk = {
  stage: 'green',
  issue: 7,
  gate: 'api-report',
  step: 'one',
  command: ['pnpm', 'check'],
  worktree: '/tree',
  stopped: () => false,
};
const BOUND_S = 300;

function rigOf(waitS: number, alwaysCi: readonly string[] = [], backedOff = false) {
  const calls: string[] = [];
  const log = fakeLog();
  const ci: GateExecutor = {
    run: ({ gate }) =>
      op('ci-run')(async () => {
        calls.push(`run ${gate}`);
        return Promise.resolve({ kind: 'not-asked' });
      }),
    close: ({ issue }) =>
      op('ci-close')(async () => {
        calls.push(`close ${String(issue)}`);
        return Promise.resolve();
      }),
  };
  const executor = overflowExecutor({
    ci,
    ciGates: ['api-report', 'vocabulary'],
    alwaysCi,
    maxLocalWaitSeconds: BOUND_S,
    expectedWaitMs: () => waitS * 1000,
    backedOff: () => backedOff,
    log,
  });
  return { calls, log, executor };
}

describe('the overflow executor: unit tests generated from this BDD description: Given a bound for the local wait, When a gate asks where it runs, Then it stays on this machine up to the bound (OVF-01), it goes to CI over the bound (OVF-02), a listed gate always goes to CI (OVF-03), a gate that CI cannot judge is never asked about (OVF-04), each choice is an event with the wait and the bound, and only an item that went to CI is closed there, once (OVF-05), and while CI is backed off each gate stays here, also a listed one (OVF-06)', () => {
  it('[OVF-01] a wait up to the bound keeps the gate on this machine (valid)', async () => {
    const { calls, executor, log } = rigOf(BOUND_S);
    expect(await run(executor.run(ASK))).toMatchObject({ value: { kind: 'not-asked' } });
    expect(calls).toStrictEqual([]);
    expect(log.events[0]).toMatchObject({
      event: 'gate-placed',
      detail: { where: 'local', why: 'wait', expectedWaitS: 300, maxLocalWaitS: 300 },
    });
  });

  it('[OVF-02] a wait over the bound sends the gate to CI (valid)', async () => {
    const { calls, executor, log } = rigOf(BOUND_S + 1);
    await run(executor.run(ASK));
    expect(calls).toStrictEqual(['run api-report']);
    expect(log.events[0]?.detail).toMatchObject({ where: 'ci', why: 'wait' });
  });

  it('[OVF-03] a listed gate goes to CI with no wait (valid)', async () => {
    const { calls, executor, log } = rigOf(0, ['api-report']);
    await run(executor.run(ASK));
    await run(executor.run({ ...ASK, gate: 'vocabulary' }));
    expect(calls).toStrictEqual(['run api-report']);
    expect(log.events.map(({ detail }) => detail?.['why'])).toStrictEqual(['listed', 'wait']);
  });

  it('[OVF-04] a gate that CI cannot judge stays here with no event (invalid)', async () => {
    const { calls, executor, log } = rigOf(1e6, ['red-proof']);
    await run(executor.run({ ...ASK, gate: 'red-proof' }));
    expect([calls, log.events]).toStrictEqual([[], []]);
  });

  it('[OVF-05] only an item that went to CI is closed there, and once (exceptional)', async () => {
    const local = rigOf(0);
    await run(local.executor.run(ASK));
    await run(local.executor.close(ASK));
    expect(local.calls).toStrictEqual([]);
    const away = rigOf(1e6);
    await run(away.executor.run(ASK));
    await run(away.executor.close({ ...ASK, issue: 8 }));
    await run(away.executor.close(ASK));
    await run(away.executor.close(ASK));
    expect(away.calls).toStrictEqual(['run api-report', 'close 7']);
  });

  it('[OVF-06] while CI is backed off a listed gate and a gate over the bound stay on this machine, and nothing is closed (exceptional)', async () => {
    const { calls, executor, log } = rigOf(BOUND_S + 1, ['api-report'], true);
    expect(await run(executor.run(ASK))).toMatchObject({ value: { kind: 'not-asked' } });
    await run(executor.run({ ...ASK, gate: 'vocabulary' }));
    await run(executor.close(ASK));
    expect(calls).toStrictEqual([]);
    expect(log.events.map(({ detail }) => [detail?.['where'], detail?.['why']])).toStrictEqual([
      ['local', 'backed-off'],
      ['local', 'backed-off'],
    ]);
    const idle = rigOf(0, [], true);
    await run(idle.executor.run(ASK));
    expect(idle.log.events[0]?.detail).toMatchObject({ where: 'local', why: 'wait' });
  });
});
