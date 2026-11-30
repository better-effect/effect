import { memo } from '@better-effect/cache';
declare const queryRows: () => string;

const cache = memo(() => queryRows(), { capacity: 1 });
export const rows = cache();
