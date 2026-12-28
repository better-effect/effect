import { describe, expect, it } from '@rstest/core';
import { reportEnding } from '../../kernel/src/internal/ending.ts';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { ok } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import type { CallObject } from '../../kernel/test/support/call.ts';
import { asOp, callWith } from '../../kernel/test/support/call.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { provide } from '../src/provide.ts';

const missing = new Error('the inner run gave no defect');

describe('core/outcome direct settle', () => {
  it('[ODS-01] a direct settle keeps the lost errors when the call object is rebuilt on the way @DL-182', async () => {
    const thrown = new Error('defect');
    const lost = new Error('lost');
    const reporting = asOp<never>(async (options) => {
      reportEnding(options, { kind: 'defect', value: thrown, errors: [lost] });
      return Promise.reject(thrown);
    });
    const forwarding = asOp<never, never, { n?: number }>(async (options) => {
      const inner = await callWith(settle(reporting), options);
      return throwNow(
        inner.kind === 'ok' && inner.value.kind === 'defect' ? inner.value.defect : missing,
      );
    });

    const outcomes = [
      await callWith(settle(forwarding), { deps: { n: 1 } }),
      await callWith(settle(forwarding), Object.freeze({ deps: { n: 1 } })),
      await callWith(settle(forwarding), {}),
      await callWith(settle(provide(forwarding, { n: 2 })), { deps: {} }),
    ];

    const settled = { kind: 'ok', value: { kind: 'defect', defect: thrown, errors: [lost] } };
    expect(outcomes).toStrictEqual([settled, settled, settled, settled]);
    for (const outcome of outcomes) {
      expect(outcome.kind === 'ok' && outcome.value.kind === 'defect' && outcome.value.defect).toBe(
        thrown,
      );
    }
  });

  it('[ODS-02] [regression] a nested run keeps the lost errors for the outer settle @DL-182', async () => {
    const thrown = new Error('defect');
    const lost = new Error('lost');
    const reporting = asOp<never>(async function (options?: CallObject, legacy?: CallObject) {
      reportEnding(legacy ?? options, { kind: 'defect', value: thrown, errors: [lost] });
      return Promise.reject(thrown);
    });
    const forwarding = asOp<never>(async function (options?: CallObject, legacy?: CallObject) {
      const inner = await run(reporting, {}, legacy ?? options);
      return throwNow(inner.kind === 'defect' ? inner.defect : missing);
    });

    const outcome = await run(settle(forwarding), {}, {});

    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'defect', defect: thrown, errors: [lost] },
    });
    expect(outcome.kind === 'ok' && outcome.value.kind === 'defect' && outcome.value.defect).toBe(
      thrown,
    );
  });

  it('[ODS-03] [regression] a direct settle never writes to the call object of the caller', async () => {
    const gate = deferred<undefined>();
    const target = asOp<number>(async () => {
      await gate.promise;
      return ok(1);
    });
    const marker = Symbol('marker');
    const options = { deps: { n: 1 }, [marker]: 7 };
    const descriptors = Object.getOwnPropertyDescriptors(options);
    const keys = Reflect.ownKeys(options);

    const pending = callWith(settle(target), options);
    expect(Reflect.ownKeys(options)).toStrictEqual(keys);
    expect(Object.getOwnPropertyDescriptors(options)).toStrictEqual(descriptors);
    gate.resolve(undefined);

    expect(await pending).toStrictEqual({ kind: 'ok', value: { kind: 'ok', value: 1 } });
    expect(Reflect.ownKeys(options)).toStrictEqual(keys);
    expect(Object.getOwnPropertyDescriptors(options)).toStrictEqual(descriptors);
  });

  it('[ODS-04] two overlapping calls with one object each report only their own lost errors', async () => {
    const thrown = new Error('defect');
    const first = new Error('lost by the first call');
    const second = new Error('lost by the second call');
    const gate = deferred<undefined>();
    let calls = 0;
    const reporting = asOp<never>(async (options) => {
      calls += 1;
      const lost = calls === 1 ? first : second;
      reportEnding(options, { kind: 'defect', value: thrown, errors: [lost] });
      await gate.promise;
      return throwNow(thrown);
    });
    const options = { deps: { n: 1 } };

    const pending = [callWith(settle(reporting), options), callWith(settle(reporting), options)];
    gate.resolve(undefined);

    expect(await Promise.all(pending)).toStrictEqual([
      { kind: 'ok', value: { kind: 'defect', defect: thrown, errors: [first] } },
      { kind: 'ok', value: { kind: 'defect', defect: thrown, errors: [second] } },
    ]);
  });

  it('[ODS-05] a direct settle hands non-enumerable deps to the body by identity after one read', async () => {
    const deps = { n: 1 };
    let reads = 0;
    const options = Object.defineProperty({}, 'deps', {
      enumerable: false,
      get: () => {
        reads += 1;
        return deps;
      },
    });
    const seesCallerDeps = op<{ deps: { n: number } }>('seesCallerDeps')(
      async (ctx) => await Promise.resolve(Object.is(ctx.deps, deps)),
    );

    const outcome = await callWith(settle(seesCallerDeps), options);

    expect(outcome).toStrictEqual({ kind: 'ok', value: { kind: 'ok', value: true } });
    expect(reads).toBe(1);
  });

  it('[ODS-06] a direct settle gives a settled defect with the error of a throwing deps getter', async () => {
    const thrown = new Error('deps getter');
    const options = Object.defineProperty({}, 'deps', {
      enumerable: true,
      get: () => throwNow(thrown),
    });
    const needsDeps = op<{ deps: { n: number } }>('needsDeps')(
      async ({ deps }) => await Promise.resolve(deps.n),
    );

    const outcome = await callWith(settle(needsDeps), options);

    expect(outcome).toStrictEqual({ kind: 'ok', value: { kind: 'defect', defect: thrown } });
    expect(outcome.kind === 'ok' && outcome.value.kind === 'defect' && outcome.value.defect).toBe(
      thrown,
    );
  });
});
