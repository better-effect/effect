import { op, sleep } from '@better-effect/core';

export const wait = op('wait')(async () => {
  await sleep('5 seconds');
});
