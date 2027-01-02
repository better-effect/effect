import { panic, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { wire } from '../src/index.ts';

describe('wire options are read once at the call (PC-019)', () => {
  it('[PC-019:6] wire keeps the signal it was called with', async () => {
    const options: { signal?: AbortSignal } = {};
    let runs = 0;
    const app = wire(
      {
        value: () => {
          runs += 1;
          return 1;
        },
      },
      options,
    );
    Reflect.set(options, 'signal', AbortSignal.abort(new Error('late signal')));
    expect(await run(app)).toStrictEqual({ kind: 'ok', value: { value: 1 } });
    expect(runs).toBe(1);
  });

  it('[PC-019:6] [regression] wire keeps onBuildFailure it was called with', async () => {
    const options: { onBuildFailure?: 'retry' | 'keep' } = { onBuildFailure: 'retry' };
    let runs = 0;
    const app = wire(
      {
        value: () => {
          runs += 1;
          if (runs === 1) return panic(new Error('transient'));
          return runs;
        },
      },
      options,
    );
    Reflect.set(options, 'onBuildFailure', 'keep');
    expect((await run(app)).kind).toBe('defect');
    expect(await run(app)).toStrictEqual({ kind: 'ok', value: { value: 2 } });
    expect(runs).toBe(2);
  });
});
