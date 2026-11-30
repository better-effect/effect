import { op, settle, unwrap } from '@better-effect/core';

const sub = op('sub')(async () => 1);

export const main = op('main')(async ({ use }) => {
  return unwrap(await use(settle(sub)));
});
