import { op } from '@better-effect/core';

let hits = 0;

export const count = op()(async () => {
  hits++;
  return hits;
});
