import { op, race } from '@better-effect/core';

const slow = op('slow')(async () => 1);
const fast = op('fast')(async () => 2);

export const winner = race([slow, fast]);
