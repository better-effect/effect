import { retry } from '@better-effect/core';

declare const attempt: () => Promise<number>;

export const policy = retry(attempt, { delay: '1 minute' });
