import { op } from '@better-effect/core';
import { memo } from '@better-effect/cache';
declare const load: (id: string) => Promise<string>;

const cache = memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k, capacity: 4 });
export const read = op('read')(async ({ use }) => {
  return await use(cache('a'));
});
