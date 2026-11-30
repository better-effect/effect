import { op } from '@better-effect/core';
export const g = op<{ deps: { rows: Rows } }>()(async function g({ deps }) {
  const total = sum(deps.rows, 1);
  return total;
});
