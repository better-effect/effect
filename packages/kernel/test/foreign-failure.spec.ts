import { describe, expect, it } from '@rstest/core';
import { NamedError } from '../src/named-error.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { scope } from '../src/scope.ts';
import { throwNow } from './support/ops.ts';

class Gone extends NamedError('Gone')<{ id: string }> {}

interface Leak {
  taken?: (error: Gone) => never;
}

function caught(act: () => unknown): unknown {
  try {
    act();
  } catch (thrown) {
    return thrown;
  }
  return undefined;
}

async function caughtPromise(pending: Promise<unknown>): Promise<unknown> {
  try {
    return await pending;
  } catch (thrown) {
    return thrown;
  }
}

function foreignFailureMessage(donorName: string, takerName: string): string {
  return `${takerName} received a failure signal from ${donorName}; call fail() with the context of the running op`;
}

function donor(leak: Leak, name = 'donor') {
  return op<{ errors: Gone }>(name)(async (ctx) => {
    leak.taken = (error) => ctx.fail(error);
    return Promise.resolve('donated');
  });
}

async function takeForeignFail(error: Gone) {
  const leak: Leak = {};
  expect(await run(donor(leak))).toEqual({ kind: 'ok', value: 'donated' });
  const taker = op<{ errors: Gone }>('taker')(async () => {
    leak.taken?.(error);
    return Promise.resolve('not reached');
  });
  return run(taker);
}

describe('foreign failures', () => {
  it('[new] a fail taken from another op ends the op as a defect', async () => {
    const outcome = await takeForeignFail(new Gone({ id: '1' }));
    expect(outcome.kind).toBe('defect');
  });

  it('[new] the defect of a foreign fail names both ops and the fix and keeps the error as its cause', async () => {
    const gone = new Gone({ id: '2' });
    const outcome = await takeForeignFail(gone);
    const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
    expect(defect).toBeInstanceOf(TypeError);
    expect(defect instanceof TypeError && defect.message).toBe(
      foreignFailureMessage('donor', 'taker'),
    );
    expect(defect instanceof TypeError && defect.cause).toBe(gone);
  });

  it('[new] an inline sub-op that calls the fail of the outer op ends as a defect that names both ops', async () => {
    const gone = new Gone({ id: '3' });
    const outer = op<{ errors: Gone }>('outer')(async (ctx) => {
      const inner = op<{ errors: Gone }>('inner')(() => ctx.fail(gone));
      return ctx.use(inner);
    });
    const outcome = await run(outer);
    const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
    expect(defect).toBeInstanceOf(TypeError);
    expect(defect instanceof TypeError && defect.message).toBe(
      foreignFailureMessage('outer', 'inner'),
    );
  });

  it('[new] a foreign fail after a swallowed own fail is a defect that reports the own failure as lost', async () => {
    const own = new Gone({ id: 'own' });
    const foreign = new Gone({ id: 'foreign' });
    const leak: Leak = {};
    await run(donor(leak));
    const taker = op<{ errors: Gone }>('taker')(async (ctx) => {
      caught(() => ctx.fail(own));
      leak.taken?.(foreign);
      return Promise.resolve('not reached');
    });
    const outcome = await run(taker);
    expect(outcome.kind).toBe('defect');
    const errors = outcome.kind === 'defect' ? outcome.errors : undefined;
    expect(errors).toContain(own);
  });

  it('[regression] fail of the running op ends it as a failure with that error', async () => {
    const gone = new Gone({ id: '4' });
    const own = op<{ errors: Gone }>('own')(async (ctx) => {
      ctx.fail(gone);
      return Promise.resolve('not reached');
    });
    expect(await run(own)).toEqual({ kind: 'failure', error: gone });
  });

  it('[regression] the failure of a sub-op taken with use is a failure of the parent', async () => {
    const gone = new Gone({ id: '5' });
    const child = op<{ errors: Gone }>('child')(async (ctx) => {
      ctx.fail(gone);
      return Promise.resolve('not reached');
    });
    const parent = op<{ errors: Gone }>('parent')(async (ctx) => ctx.use(child));
    expect(await run(parent)).toEqual({ kind: 'failure', error: gone });
  });

  it('[regression] an earlier fail of the same run that is thrown again after a later one is still its failure', async () => {
    const first = new Gone({ id: 'first' });
    const second = new Gone({ id: 'second' });
    const twice = op<{ errors: Gone }>('twice')(async (ctx) => {
      const earlier = caught(() => ctx.fail(first));
      caught(() => ctx.fail(second));
      return Promise.resolve(throwNow(earlier));
    });
    expect(await run(twice)).toEqual({ kind: 'failure', error: first });
  });

  it('[regression] a body that swallows a fail and returns still ends with the last failure', async () => {
    const first = new Gone({ id: 'first' });
    const last = new Gone({ id: 'last' });
    const swallowing = op<{ errors: Gone }>('swallowing')(async (ctx) => {
      caught(() => ctx.fail(first));
      caught(() => ctx.fail(last));
      return Promise.resolve('returned');
    });
    expect(await run(swallowing)).toEqual({ kind: 'failure', error: last });
  });

  it('[regression] a plain thrown value is a defect', async () => {
    const boom = new Error('boom');
    const plain = op('plain')(async () => Promise.reject(boom));
    expect(await run(plain)).toEqual({ kind: 'defect', defect: boom });
  });

  it('[regression] a fail of this op that crosses a scope body is still its failure', async () => {
    const gone = new Gone({ id: '6' });
    const parent = op<{ errors: Gone }>('parent')(async (ctx) =>
      ctx.use(scope<string>(async () => Promise.resolve(ctx.fail(gone)))),
    );
    expect(await run(parent)).toEqual({ kind: 'failure', error: gone });
  });

  it('[regression] an outer op that swallows the defect of its inner op still ends with its own failure', async () => {
    const own = new Gone({ id: 'own' });
    const innerDefect = new Error('inner defect');
    const inner = op('inner')(async () => Promise.reject(innerDefect));
    const outer = op<{ errors: Gone }>('outer')(async (ctx) => {
      caught(() => ctx.fail(own));
      await caughtPromise(ctx.use(inner));
      return Promise.resolve('returned');
    });
    expect(await run(outer)).toEqual({ kind: 'failure', error: own });
  });
});
