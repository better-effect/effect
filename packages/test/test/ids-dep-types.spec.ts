import { cryptoIds, op, run } from '@better-effect/core';
import type { IdSource } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { typeOnly } from '../../kernel/test/support/expect-type.ts';
import { assertOk, fakeIds } from '../src/index.ts';
import { UUID_V4 } from './support/id-source-contract.ts';

const makeId = op<{ deps: { ids: IdSource } }>('makeId')(async ({ deps }) =>
  Promise.resolve(deps.ids.randomUUID()),
);

describe('test/ids-dep-types', () => {
  it('[IDT-01] an op with an ids dep runs with cryptoIds and is refused without ids', async () => {
    typeOnly(() => [
      // @ts-expect-error -- "ids" is missing
      run(makeId, {}),
    ]);
    const outcome = await run(makeId, { ids: cryptoIds });
    expect(outcome.kind).toBe('ok');
    expect(assertOk(outcome)).toMatch(UUID_V4);
  });

  it('[IDT-02] the same op runs with fakeIds', async () => {
    const outcome = await run(makeId, { ids: fakeIds({ seed: 1 }) });
    expect(outcome.kind).toBe('ok');
    expect(assertOk(outcome)).toMatch(UUID_V4);
  });
});
