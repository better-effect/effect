import { op } from '@better-effect/core';
export const blank = op('')(async () => 1);
export const bare = op()(async () => 2);
