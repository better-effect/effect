import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';

interface Counted {
  deps: { n?: number };
}

const readDeps = op<Counted>('readDeps')(async ({ deps }) => Promise.resolve(deps));

describe('run deps', () => {
  it('[regression] [RD-1] a run without deps gives the op an empty deps object', async () => {
    expect(await run(readDeps)).toStrictEqual({ kind: 'ok', value: {} });
  });

  it('[regression] [RD-2] a run with undefined deps gives the op an empty deps object', async () => {
    expect(await run(readDeps, undefined)).toStrictEqual({ kind: 'ok', value: {} });
  });

  it('[regression] [RD-3] a run with null deps from untyped code gives the op an empty deps object', async () => {
    // @ts-expect-error -- null is not accepted by the types; JavaScript callers may still pass it
    expect(await run(readDeps, null)).toStrictEqual({ kind: 'ok', value: {} });
  });

  it('[regression] [RD-4] deps that the caller passes reach the op by reference', async () => {
    const deps = { n: 1 };
    const outcome = await run(readDeps, deps);
    expect(outcome.kind === 'ok' ? outcome.value : undefined).toBe(deps);
  });
});
