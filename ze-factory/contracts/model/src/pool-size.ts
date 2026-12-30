import type { Answer } from './model.ts';

export const AUTO_SIZE = 'auto';
const WORKERS_FOR_EACH = 2;

export type PoolSize = number | typeof AUTO_SIZE;

export function poolSizeOf(size: PoolSize, answer: Pick<Answer, 'lines'>): number {
  if (size !== AUTO_SIZE) return size;
  const workers = answer.lines.reduce((sum, line) => sum + line.workers, 0);
  return Math.ceil(workers / WORKERS_FOR_EACH);
}
