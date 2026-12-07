import { op } from '@better-effect/core';

const sub = op('sub')(async () => 1);

export const main = op('main')(async ({ use }) => {
  await use(sub);
});
