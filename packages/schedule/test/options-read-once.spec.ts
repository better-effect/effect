import { run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { failWith, flush, scripted, succeed } from './support/ops.ts';

describe('schedule/retry options are read once at the call (PC-019)', () => {
  it('[PC-019:3] retry keeps the retryOnError it was called with', async () => {
    const options = { times: 2, retryOnError: () => true };
    const subject = scripted(() => failWith('x'));
    const target = retry(subject.op, options);
    Reflect.set(options, 'retryOnError', () => false);
    expect(await run(target)).toStrictEqual({ kind: 'failure', error: 'x' });
    expect(subject.runs()).toBe(3);
  });

  it('[PC-019:3] retry keeps the retryIf it was called with', async () => {
    const options = { times: 1, retryIf: () => true };
    const subject = scripted(() => succeed(1));
    const target = retry(subject.op, options);
    Reflect.set(options, 'retryIf', () => false);
    expect(await run(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(subject.runs()).toBe(2);
  });

  it('[PC-019:3] retry keeps the policy it was called with', async () => {
    const options = { times: 3, policy: (): number | undefined => 0 };
    const subject = scripted(() => failWith('x'));
    const target = retry(subject.op, options);
    Reflect.set(options, 'policy', () => undefined);
    expect(await run(target)).toStrictEqual({ kind: 'failure', error: 'x' });
    expect(subject.runs()).toBe(4);
  });

  it('[PC-019:3] retry keeps the delay it was called with', async () => {
    const clock = fakeClock();
    const options = { times: 1, delay: 250 };
    const subject = scripted(() => failWith('x'));
    const target = retry(subject.op, options);
    Reflect.set(options, 'delay', 5000);
    const pending = run(target, {}, { clock });
    await flush();
    expect(clock.pending()).toStrictEqual([250]);
    await clock.advance(250);
    expect(await pending).toStrictEqual({ kind: 'failure', error: 'x' });
    expect(subject.runs()).toBe(2);
  });
});
