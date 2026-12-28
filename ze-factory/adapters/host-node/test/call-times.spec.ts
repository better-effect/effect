import { err, fakeClock, op, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { describe, expect, it } from '@rstest/core';
import { CALLS_MAX, callRecorder } from '../src/call-times.ts';

const INPUT = Object.freeze({ command: 'git', args: ['fetch', 'secret-branch'], timeout: 1000 });

function rig(ms = 30) {
  const clock = fakeClock({ now: 5000, sleep: 'virtual' });
  const calls = callRecorder(() => clock.now());
  const names: string[] = [];
  const exec: Exec = () =>
    op<{ errors: ExecError }>('inner')(async () => {
      names.push(`open ${String(calls.inFlight())}`);
      await clock.advance(ms);
      return { code: 0, stdout: 'out', stderr: '' };
    });
  return { clock, calls, exec, names };
}

describe('the times of the calls: unit tests generated from this BDD description: Given an exec with a recorder, When a call with a kind runs, Then its kind, its place and its time are kept and nothing else, it counts as open while it runs, and its value or its error passes through; When the calls are drained, Then the list starts again; When too many calls come, Then the rest is only counted', () => {
  it('[CALT-01] two calls are kept with their place, and a drain gives them once (valid)', async () => {
    const { clock, calls, exec, names } = rig();
    const wrapped = calls.wrap(exec, () => 'git.fetch');
    expect(await run(wrapped(INPUT))).toMatchObject({ kind: 'ok', value: { stdout: 'out' } });
    await clock.advance(10);
    await run(wrapped(INPUT));
    expect(names).toStrictEqual(['open 1', 'open 1']);
    expect(calls.inFlight()).toBe(0);
    const batch = calls.drain();
    expect(batch).toStrictEqual({
      from: 5000,
      calls: [
        ['git.fetch', 0, 30],
        ['git.fetch', 40, 30],
      ],
      dropped: 0,
    });
    expect(JSON.stringify(batch)).not.toContain('secret');
    expect(calls.drain()).toBeUndefined();
  });

  it('[CALT-02] a call with no kind goes to the exec as it is (invalid)', async () => {
    const { calls, exec } = rig();
    await run(calls.wrap(exec, () => undefined)(INPUT));
    expect(calls.drain()).toBeUndefined();
  });

  it('[CALT-03] a call that fails keeps its error and its time, and a clock that goes back gives no negative time (exceptional)', async () => {
    const { clock, calls } = rig();
    const error = new ExecError({ message: 'no', command: ['git'], reason: 'failed' });
    const failing: Exec = () => async () => {
      await clock.setTime(10);
      return err(error);
    };
    const wrapped = calls.wrap(failing, () => 'git.push');
    expect(await run(wrapped(INPUT))).toMatchObject({ kind: 'failure', error });
    expect(calls.drain()?.calls).toStrictEqual([['git.push', 0, 0]]);
  });

  it('[CALT-04] the calls over the limit are counted and not kept (exceptional)', async () => {
    const { calls, exec } = rig(0);
    const wrapped = calls.wrap(exec, () => 'gh.other');
    for (let call = 0; call < CALLS_MAX + 2; call += 1) await run(wrapped(INPUT));
    const batch = calls.drain();
    expect([batch?.calls.length, batch?.dropped]).toStrictEqual([CALLS_MAX, 2]);
  });
});
