import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { all } from '../src/all.ts';
import { shield } from '../src/shield.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  defectOf,
  early,
  failing,
  flushAll,
  settledPlain,
  suppressedOf,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { start } from './support/started.ts';

const LOST = 'lost-failure';

describe('shield/lost-errors', () => {
  it('[B-Cause-coreconc01-03] [regression] errors lost inside the shield reach the caller on the defect', async () => {
    const boom = new Error('boom-in-shield');
    const outcome = await settledPlain(shield(all([failing(LOST), throwing(boom)])));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toStrictEqual([LOST]);
  });

  it('[B-Cause-coreconc01-03] [regression] a pending abort replaces the errors lost inside the shield', async () => {
    const gate = deferred<undefined>();
    const boom = new Error('boom-after-abort');
    const gated = op<{ errors: string }>('gated')(async (ctx) => {
      await gate.promise;
      return ctx.use(all([failing(LOST), throwing(boom)]));
    });
    const started = await start(shield(gated));
    started.controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toStrictEqual([123]);
  });

  it('[B-Cause-coreconc01-03] [regression] a direct call rejects with a defect and resolves a typed failure as data', async () => {
    const boom = new Error('boom-direct');
    await expect(early(shield(throwing(boom))({}))).rejects.toBe(boom);
    expect(await shield(failing('bad'))({})).toStrictEqual({ kind: 'failure', error: 'bad' });
  });
});
