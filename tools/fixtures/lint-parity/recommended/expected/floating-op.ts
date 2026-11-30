import { op } from '@better-effect/core';

const sub = op()(async () => 1);

export const main = op()(async ({ use }) => {
  await use(sub);
});
