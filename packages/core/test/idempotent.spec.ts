import { describe, expect, it } from '@rstest/core';
import { idempotent } from '../src/idempotent.ts';
import type { Idempotent } from '../src/idempotent.ts';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { TimeoutLimitError } from '../../kernel/src/named-error.ts';
import { timeout } from '../src/timeout.ts';
import { map, mapError, tap } from '../src/transform.ts';
import type { Op, RunContext } from '../../kernel/src/types.ts';
import {
  expectAssignable,
  expectNotAssignable,
  typeOnly,
} from '../../kernel/test/support/expect-type.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { asOp, callWith } from '../../kernel/test/support/call.ts';

interface Spec {
  errors: string;
}

const fetchRow = op('fetchRow')(async () => Promise.resolve(1));
const failsWith = op<Spec>('failsWith')((ctx) => ctx.fail('nope'));

describe('core/idempotent', () => {
  it('[DL-48 DV-38] idempotent(op) returns an op that carries the mark', () => {
    const marked = idempotent(fetchRow);
    expect(marked.idempotent).toBe(true);
    expectAssignable<Op<number>, typeof marked>();
    expectAssignable<Idempotent, typeof marked>();
  });

  it('[DL-48] the marked op behaves exactly like the original', async () => {
    expect(await run(settle(idempotent(fetchRow)), {})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ok', value: 1 },
    });
    expect(await run(settle(idempotent(failsWith)), {})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'failure', error: 'nope' },
    });
  });

  it('[DL-48] [regression] deps and run context reach the original unchanged', async () => {
    const seen: { deps?: unknown; ctx?: RunContext | undefined } = {};
    const probe: Op<number, never, { id: number }> = asOp(async (options) => {
      seen.deps = options?.deps;
      seen.ctx = options;
      return Promise.resolve({ kind: 'ok', value: 1 });
    });
    const deps = { id: 7 };
    const ctx: RunContext = { signal: abortController().signal };
    await callWith(idempotent(probe), { ...ctx, deps });
    expect(seen.deps).toBe(deps);
    expect(seen.ctx?.signal).toBe(ctx.signal);
  });

  it('[DL-48 DV-38] the marked op keeps the name of the original', () => {
    expect(idempotent(fetchRow).name).toBe('fetchRow');
  });

  it('[DL-48] the original op is left untouched', () => {
    const marked = idempotent(fetchRow);
    expect(marked).not.toBe(fetchRow);
    expect('idempotent' in fetchRow).toBe(false);
  });

  it('[DL-48] the mark cannot be changed afterwards', () => {
    const marked = idempotent(fetchRow);
    expect(() => {
      Object.assign(marked, { idempotent: false });
    }).toThrow(TypeError);
    expect(marked.idempotent).toBe(true);
  });

  it('[DL-48] marking twice is harmless', async () => {
    const twice = idempotent(idempotent(fetchRow));
    expect(twice.idempotent).toBe(true);
    expect(await twice({})).toStrictEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-48] a defect of the original passes through the mark', async () => {
    const boom = new Error('boom');
    const broken = op('broken')<never>(() => throwNow(boom));
    await expect(idempotent(broken)({})).rejects.toBe(boom);
  });

  it('[DL-48] only an op can be marked (checked by the compiler, see typetest-idempotent.ts)', () => {
    typeOnly(() => {
      // @ts-expect-error -- a number is not an op
      idempotent(42);
      // @ts-expect-error -- a plain object is not an op
      idempotent({});
    });
    expect(typeof idempotent).toBe('function');
  });

  it('[DL-48 DV-38] timeout without a fallback keeps the mark', () => {
    const wrapped = timeout(idempotent(fetchRow), 100);
    expect(wrapped.idempotent).toBe(true);
    expectAssignable<Idempotent, typeof wrapped>();
    expectAssignable<Op<number, TimeoutLimitError>, typeof wrapped>();
  });

  it('[DL-48] [regression] a marked op under timeout still times out as before', async () => {
    const clock = manualClock();
    const slow = idempotent(
      op('slow')(async (ctx) => {
        await ctx.sleep(60_000);
        return 1;
      }),
    );
    const pending = callWith(settle(timeout(slow, 50)), { clock });
    await clock.advance(50);
    const outcome = await pending;
    expect(outcome.kind).toBe('ok');
    const result = outcome.kind === 'ok' ? outcome.value : undefined;
    expect(result?.kind).toBe('failure');
    const error = result?.kind === 'failure' ? result.error : undefined;
    expect(error).toBeInstanceOf(TimeoutLimitError);
    expect(error instanceof TimeoutLimitError ? error.ms : undefined).toBe(50);
  });

  it('[DL-48] a marked op under an invalid timeout still rejects', async () => {
    await expect(timeout(idempotent(fetchRow), Number.NaN)({})).rejects.toBeInstanceOf(RangeError);
  });

  it('[DL-48] timeout of an unmarked op stays unmarked', () => {
    const wrapped = timeout(fetchRow, 100);
    expect('idempotent' in wrapped).toBe(false);
    expectNotAssignable<Idempotent, typeof wrapped>();
  });

  it('[DL-48 D-H7-10] timeout with a fallback does not keep the mark', () => {
    const wrapped = timeout(idempotent(fetchRow), 100, {
      orElse: () => fetchRow,
    });
    expect('idempotent' in wrapped).toBe(false);
    expectNotAssignable<Idempotent, typeof wrapped>();
  });

  it.each(['map', 'tap', 'mapError'] as const)(
    '[DL-48 D-H7-10] other combinators drop the mark (%s)',
    (name) => {
      const marked = idempotent(failsWith);
      const dropWith = () => {
        if (name === 'map') {
          return map(marked, (value) => value);
        }
        if (name === 'tap') {
          return tap(marked, () => undefined);
        }
        return mapError(marked, (error) => error);
      };
      const dropped = dropWith();
      expect('idempotent' in dropped).toBe(false);
      expectNotAssignable<Idempotent, typeof dropped>();
    },
  );

  it('[DL-48] an op without the mark is not an Idempotent', () => {
    expectNotAssignable<Idempotent, typeof fetchRow>();
    expectAssignable<{ readonly idempotent: true }, Idempotent>();
    expectAssignable<Idempotent, { readonly idempotent: true }>();
  });
});
