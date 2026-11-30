import { op } from '@better-effect/core';
import { memo } from '@better-effect/cache';
import { wire } from '@better-effect/wire';

declare const load: (key: string) => Promise<string>;

export const app = wire({
  secret: () =>
    op('secret')(async () => {
      const cache = memo((key: string) => load(key), { key: (key) => key });
      return { read: (key: string) => cache(key) };
    }),
});

export const perRun = op('perRun')(async () => {
  const cache = memo((key: string) => load(key), { key: (key) => key });
  return cache('a');
});
