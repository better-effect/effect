import { op } from '@better-effect/core';
export const g = op('g')(async ({ now }) => {
  const startedAt = now();
  return startedAt;
});
