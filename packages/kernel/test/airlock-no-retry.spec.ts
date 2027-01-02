import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import { run } from '../src/run.ts';
import { abortController } from './support/abort-controller.ts';
import { defectOf, reasonOf, spy, throwNow, untilAborted } from './support/ops.ts';

class FlaggedError extends NamedError('FlaggedError')<{ readonly cause: unknown }> {
  readonly transient = true as const;
}

const classifyThrown = (thrown: unknown): Error => new FlaggedError({ cause: thrown });

describe('core/airlock-no-retry-option', () => {
  it('[SP-12 DL-56 DV-14 QS-34] [regression] an airlock written with retryOnError false makes exactly one call per run', async () => {
    const call = spy(async () => Promise.resolve(5));
    const pg = airlock({ classify: classifyThrown, retryOnError: false });
    expect(await run(pg(call.fn))).toStrictEqual({ kind: 'ok', value: 5 });
    expect(call.calls).toHaveLength(1);
  });

  it('[SP-12 DL-56 DV-14] [regression] a rejection with retryOnError false is classified once and is not tried again', async () => {
    const boom = new Error('boom');
    const call = spy(async () => Promise.reject(boom));
    const classify = spy(classifyThrown);
    const outcome = await run(airlock({ classify: classify.fn, retryOnError: false })(call.fn));
    expect(outcome.kind).toBe('failure');
    expect(call.calls).toHaveLength(1);
    expect(classify.calls).toHaveLength(1);
    expect(classify.calls[0]?.[0]).toBe(boom);
  });

  it('[QS-34 CC-15] [regression] an airlock without retryOnError makes one call for a failure that carries no flag', async () => {
    const call = spy(async () => Promise.reject(new Error('boom')));
    const unflagged = (thrown: unknown): Error => new Error('classified', { cause: thrown });
    const outcome = await run(airlock({ classify: unflagged })(call.fn));
    expect(outcome.kind).toBe('failure');
    expect(call.calls).toHaveLength(1);
  });

  it('[SP-12 DL-29] [regression] a classify that throws, with retryOnError false, ends the op as a defect', async () => {
    const classifierBroke = new Error('classify broke');
    const call = spy(async () => Promise.reject(new Error('boom')));
    const pg = airlock({
      classify: (): Error => throwNow(classifierBroke),
      retryOnError: false,
    });
    const outcome = await run(pg(call.fn));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(classifierBroke);
    expect(call.calls).toHaveLength(1);
  });

  it('[SP-12 DL-29 DV-06] [regression] an abort while the call is pending, with retryOnError false, ends aborted with the reason', async () => {
    const controller = abortController();
    const classify = spy(classifyThrown);
    const pg = airlock({ classify: classify.fn, retryOnError: false });
    const pending = run(
      pg(async (signal) => untilAborted(signal)),
      {},
      { signal: controller.signal },
    );
    const reason = new Error('stop');
    controller.abort(reason);
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(reason);
    expect(classify.calls).toHaveLength(0);
  });

  it('[SP-12 DL-29] [regression] a synchronous throw inside the call, with retryOnError false, is a classified failure', async () => {
    const syncError = new Error('sync');
    const call = spy((): never => throwNow(syncError));
    const outcome = await run(airlock({ classify: classifyThrown, retryOnError: false })(call.fn));
    expect(outcome.kind).toBe('failure');
    expect(call.calls).toHaveLength(1);
  });
});
