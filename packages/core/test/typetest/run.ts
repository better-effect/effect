import { op, run } from '../../src/index.ts';
import type { Clock, Result, RunContext } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { adminPage, cache, db, signal } from './fixtures.ts';
import type { DbError, Forbidden, NotFound, User } from './fixtures.ts';

typeOnly(async () => {
  expectType<Promise<Result<{ user: User; at: number }, NotFound | DbError | Forbidden>>>()(
    run(adminPage('42'), { db }, { signal }),
  );
  const outcome = await run(adminPage('42'), { db }, { signal });
  switch (outcome.kind) {
    case 'ok':
      expectType<{ user: User; at: number }>()(outcome.value);
      break;
    case 'failure':
      expectType<NotFound | DbError | Forbidden>()(outcome.error);
      break;
    case 'defect':
      expectType<unknown>()(outcome.defect);
      break;
    case 'aborted':
      expectType<unknown>()(outcome.reason);
      break;
    default:
      outcome satisfies never;
  }

  // @ts-expect-error -- deps are required when the op declares some
  await run(adminPage('42'));
  // @ts-expect-error -- a required dep is missing
  await run(adminPage('42'), {});
  // @ts-expect-error -- a dep has the wrong type
  await run(adminPage('42'), { db: 'postgres://' });
  const tick = { now: () => 0, sleep: async () => Promise.resolve() };
  // @ts-expect-error -- unknown context field
  await run(adminPage('42'), { db }, { clok: tick });

  const counted = await run(op('counted')(async () => Promise.resolve(1)));
  expectType<Result<number, never>>()(counted);
  await run(
    op('seeded')(async () => Promise.resolve(1)),
    {},
    { random: () => 0.5 },
  );

  const wide = { db, cache };
  await run(adminPage('42'), wide);

  const clock: Clock = {
    now: () => 0,
    sleep: async () => Promise.resolve(),
    monotonic: () => 0,
  };
  const context: RunContext = { clock, random: () => 0.25 };
  await run(adminPage('42'), { db }, context);
});
