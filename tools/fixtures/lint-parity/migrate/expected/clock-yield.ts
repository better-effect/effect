import { op } from '@better-effect/core';
export const g = op()(async function g({ now }) {
  const startedAt = now();
  return startedAt;
});
