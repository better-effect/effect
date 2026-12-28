import { ok, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { asOp } from '../../kernel/test/support/call.ts';
import { wire } from '../src/index.ts';

describe('wire sub-op deps', () => {
  it('[SOD-01] a sub-op run by use receives empty deps, not the deps of the wiring call @DL-182', async () => {
    const received: unknown[] = [];
    const sub = asOp(async (options) => {
      received.push(options?.deps);
      await Promise.resolve();
      return ok(1);
    });
    const app = wire({
      value: async (_deps: object, context) => {
        await context.use(sub);
        return await context.use(sub);
      },
    });
    const sentinel = { sentinel: true };

    expect(await run(app, sentinel)).toEqual({ kind: 'ok', value: { value: 1 } });
    expect(received).toStrictEqual([{}, {}]);
    expect(received[0]).not.toBe(sentinel);
    expect(received[1]).not.toBe(sentinel);
    expect(received[1]).not.toBe(received[0]);
  });
});
