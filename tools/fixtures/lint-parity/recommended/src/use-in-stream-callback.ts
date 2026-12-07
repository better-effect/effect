import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';

declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;

export const all = forEach(src, (x) => use(save(x)));
