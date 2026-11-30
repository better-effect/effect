import { op } from '@better-effect/core';

const load = op()(async () => 1);
declare function log(e: unknown): void;

export const main = op()(async ({ use }) => {
  try {
    await use(load);
  } catch (e) {
    log(e);
  }
});
