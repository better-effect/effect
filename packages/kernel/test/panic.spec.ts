import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { panic } from '../src/panic.ts';
import { run } from '../src/run.ts';
import { thrownBy } from './support/thrown-by.ts';

describe('kernel/panic', () => {
  it('[PN-01] the entry exports panic', async () => {
    const entry = await import('../src/index.ts');
    expect(Reflect.get(entry, 'panic')).toBe(panic);
  });

  it('[PN-02] panic throws the very error it gets', async () => {
    const error = new RangeError('times must be 0 or more');
    expect(await thrownBy(() => panic(error))).toBe(error);
  });

  it('[PN-03] a value that is not an Error is thrown as it is', async () => {
    const reason = { kind: 'abort-reason' };
    expect(await thrownBy(() => panic(reason))).toBe(reason);
    expect(await thrownBy(() => panic('text'))).toBe('text');
    expect(await thrownBy(() => panic(undefined))).toBeUndefined();
  });

  it('[PN-04] inside an op body a panic ends the run as a defect that carries the error', async () => {
    const error = new TypeError('bad input');
    const broken = op('broken')(() => panic(error));
    const outcome = await run(broken);
    expect(outcome).toStrictEqual({ kind: 'defect', defect: error });
  });

  it('[PN-05] a panic in a sub-op stays a defect in the op that uses it, never a typed failure', async () => {
    const error = new RangeError('bug');
    const inner = op('inner')(() => panic(error));
    const outer = op('outer')(async (ctx) => {
      await ctx.use(inner);
      return 'unreached';
    });
    const outcome = await run(outer);
    expect(outcome).toStrictEqual({ kind: 'defect', defect: error });
  });

  it('[PN-06] the return type is never, so a panic fits where any value is expected', () => {
    const checked = (times: number): number =>
      times >= 0 ? times : panic(new RangeError('times must be 0 or more'));
    expect(checked(2)).toBe(2);
    expect(() => checked(-1)).toThrow(RangeError);
  });
});
