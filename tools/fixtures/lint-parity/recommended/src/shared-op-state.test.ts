import { op } from '@better-effect/core';

let hits = 0;

export const count = op('count')(async () => {
  hits++;
  return hits;
});
