import { op } from '@better-effect/core';
export const one = op('one')(async () => {
  return 1;
});
