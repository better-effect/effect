import { op } from '../src/op.ts';
import type { Result } from '../src/result.ts';
import { run } from '../src/run.ts';
import { expectType, typeOnly } from './support/expect-type.ts';

interface Database {
  readonly name: string;
}

interface Needs {
  deps: { db: Database };
}

interface MayUse {
  deps: { cache?: Database };
}

const alone = op('alone')(async () => Promise.resolve(1));
const needy = op<Needs>('needy')(async ({ deps }) => Promise.resolve(deps.db.name.length));
const lenient = op<MayUse>('lenient')(async () => Promise.resolve(1));

typeOnly(async () => {
  expectType<Result<number, never>>()(await run(alone));
  expectType<Result<number, never>>()(await run(alone, {}));
  expectType<Result<number, never>>()(await run(alone, {}, { attempt: 2 }));
  expectType<Result<number, never>>()(await run(needy, { db: { name: 'main' } }));
  expectType<Result<number, never>>()(await run(needy, { db: { name: 'main' } }, { attempt: 2 }));
  expectType<Result<number, never>>()(await run(lenient));
  expectType<Result<number, never>>()(await run(lenient, { cache: { name: 'main' } }));

  // @ts-expect-error -- an op that needs deps cannot run without them
  await run(needy);
  // @ts-expect-error -- the deps have the wrong type
  await run(needy, { db: 1 });
  // @ts-expect-error -- the deps hold an unknown key and no known one
  await run(needy, { other: 1 });
});
