import { op } from '@better-effect/core';

interface Db {
  read: () => Promise<string>;
}
interface Clock {
  now: () => number;
}

export const stamp = op<{ deps: { db: Db; clock: Clock } }>('stamp')(async ({ deps }) => {
  return (await deps.db.read()).length;
});
