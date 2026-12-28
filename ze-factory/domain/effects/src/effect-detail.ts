import type { WriteFailure } from './effect-types.ts';

const DETAIL_LIMIT = 300;

export function detailOf(error: WriteFailure): string {
  return (error.message.trim().split('\n')[0] ?? '').slice(0, DETAIL_LIMIT);
}
