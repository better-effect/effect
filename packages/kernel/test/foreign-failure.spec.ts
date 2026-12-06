import { describe, expect, it } from '@rstest/core';
import { NamedError } from '../src/named-error.ts';
import { FOREIGN_FAILURE_MESSAGE, op } from '../src/op.ts';
import { run } from '../src/run.ts';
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

async function takeForeignFail(error: Gone) {
  const leak: Leak = {};
  const donor = op<{ errors: Gone }>('donor')(async (ctx) => {
    leak.taken = (error) => ctx.fail(error);
    return Promise.resolve('donated');
  });
  const taker = op<{ errors: Gone }>('taker')(async () => {
    leak.taken?.(error);
    return Promise.resolve('not reached');
  });
  expect(await run(donor)).toEqual({ kind: 'ok', value: 'donated' });
  return run(taker);
}

describe('foreign failures', () => {
  it('[new] a fail taken from another op ends the op as a defect', async () => {
    const outcome = await takeForeignFail(new Gone({ id: '1' }));
    expect(outcome.kind).toBe('defect');
  });

  it('[new] the defect of a foreign fail names the mistake and keeps the error as its cause', async () => {
    const gone = new Gone({ id: '2' });
    const outcome = await takeForeignFail(gone);
    const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
    expect(defect).toBeInstanceOf(TypeError);
    expect(defect instanceof TypeError && defect.message).toBe(FOREIGN_FAILURE_MESSAGE);
    expect(defect instanceof TypeError && defect.cause).toBe(gone);
  });

  it('[regression] fail of the running op ends it as a failure with that error', async () => {
    const gone = new Gone({ id: '3' });
    const own = op<{ errors: Gone }>('own')(async (ctx) => {
      ctx.fail(gone);
      return Promise.resolve('not reached');
    });
    expect(await run(own)).toEqual({ kind: 'failure', error: gone });
  });

  it('[regression] the failure of a sub-op taken with use is a failure of the parent', async () => {
    const gone = new Gone({ id: '4' });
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
});
