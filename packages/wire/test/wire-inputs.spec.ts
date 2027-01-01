import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { Factories } from '../src/index.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';

interface Db {
  query: (sql: string) => number;
}

interface AppDeps {
  readonly db: Db;
  readonly users: number;
}

describe('wire/wire-inputs', () => {
  it('[wire-inputs:10] [regression] a map typed with satisfies Factories<D> wires and runs', async () => {
    const db: Db = { query: () => 1 };
    const typed = wire({
      db: (): Db => db,
      users: (deps) => deps.db.query('x'),
    } satisfies Factories<AppDeps>);
    const outcome = await run(typed);
    expect(outcome).toStrictEqual({ kind: 'ok', value: { db, users: 1 } });
    expect(assertOk(outcome).db).toBe(db);
  });
});
