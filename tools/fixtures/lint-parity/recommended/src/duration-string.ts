import { op, sleep } from '@better-effect/core';

export const wait = op()(async () => {
  await sleep('5 seconds');
});
