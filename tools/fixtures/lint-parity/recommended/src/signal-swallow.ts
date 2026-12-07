import { op } from '@better-effect/core';

const load = op('load')(async () => 1);
declare function log(e: unknown): void;

export const main = op('main')(async ({ use }) => {
  try {
    await use(load);
  } catch (e) {
    log(e);
  }
});
