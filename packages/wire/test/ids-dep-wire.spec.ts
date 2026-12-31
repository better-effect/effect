import { cryptoIds, op, provide, run } from '@better-effect/core';
import type { IdSource } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { expectMutual, typeOnly } from '../../kernel/test/support/expect-type.ts';
import { wire } from '../src/index.ts';
import type { WireInputError } from '../src/index.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const makeId = op<{ deps: { ids: IdSource } }>('makeId')(async ({ deps }) =>
  Promise.resolve(deps.ids.randomUUID()),
);
const client = (deps: { ids: IdSource }) => provide(makeId, { ids: deps.ids });

describe('wire/ids-dep-wire', () => {
  it('[IDW-01] a factory that reads ids is refused without an ids factory and makes an id with one', async () => {
    const incomplete = wire({ client });
    expectMutual<typeof incomplete, WireInputError<'client'>>();
    typeOnly(() => [
      // @ts-expect-error -- wire: these factories read a missing dep
      run(incomplete),
    ]);
    const built = assertOk(await run(wire({ ids: () => cryptoIds, client })));
    expect(assertOk(await run(built.client))).toMatch(UUID_V4);
  });
});
