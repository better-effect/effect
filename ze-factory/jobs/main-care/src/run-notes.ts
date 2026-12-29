import type { NotedKey } from './failed-run.ts';

export interface RunNote {
  readonly id: number;
  readonly keys: readonly NotedKey[];
  readonly outside: boolean;
}
