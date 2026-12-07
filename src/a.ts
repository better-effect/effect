import { op } from '@better-effect/core';
export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {
  await sleep('5 seconds');
});
