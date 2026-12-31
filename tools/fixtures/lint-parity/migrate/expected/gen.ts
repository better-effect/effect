import { op } from '@better-effect/kit/core';
export const one = op('one')(async () => {
  return 1;
});
