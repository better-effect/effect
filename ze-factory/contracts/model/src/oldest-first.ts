import { notImplemented } from '@better-effect/kernel';

interface DatedRow {
  readonly createdAt: string;
  readonly id: number;
}

export const oldestFirst: (a: DatedRow, b: DatedRow) => number = notImplemented;
