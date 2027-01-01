import { op } from '@better-effect/kit/core';
export const g = op<{ deps: { rows: Rows } }>('g')(async ({ deps }) => {
  const total = sum(deps.rows, 1);
  return total;
});
