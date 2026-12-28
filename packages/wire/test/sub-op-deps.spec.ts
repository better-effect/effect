import { ok, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { asOp } from '../../kernel/test/support/call.ts';
import { wire } from '../src/index.ts';

describe('wire sub-op deps', () => {
  it('[SOD-01] a sub-op run by use receives empty deps, not the deps of the wiring call @DL-182', async () => {
    let received: unknown;
    const sub = asOp(async (options) => {
      received = options?.deps;
      await Promise.resolve();
      return ok(1);
    });
    const app = wire({ value: async (_deps: object, context) => await context.use(sub) });
    const sentinel = { sentinel: true };

    expect(await run(app, sentinel)).toEqual({ kind: 'ok', value: { value: 1 } });
    expect(received).toEqual({});
    expect(received).not.toBe(sentinel);
  });
});
