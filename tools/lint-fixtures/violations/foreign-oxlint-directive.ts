import { op } from '@better-effect/core';

const sub = op('sub')(async () => 1);

export const main = op('main')(async ({ use }) => {
  // oxlint-disable-next-line @better-effect/no-floating-op -- oxlint spelling of an eslint rule
  use(sub);
});
