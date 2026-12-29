import { notImplemented } from '@better-effect/kernel';

export type FailedKind = 'test' | 'gate' | 'step';

export interface NotedKey {
  readonly key: string;
  readonly kind: FailedKind;
  readonly task: string;
  readonly id: string | undefined;
  readonly spec: string | undefined;
}

export interface FailedKey extends NotedKey {
  readonly paths: readonly string[];
}

export const failedKeysOf: (log: string, step: string) => readonly FailedKey[] = () =>
  notImplemented();
