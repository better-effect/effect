import { notImplemented } from '@better-effect/kernel';

export type Environment = Readonly<Record<string, string | undefined>>;

export const ENV_BASE = 'PR_SIZE_BASE';
export const ENV_PR = 'PR_NUMBER';
export const ENV_QUEUE_REF = 'PR_SIZE_QUEUE_REF';
export const QUEUE_REMOTE = 'origin';

export interface PrIdentity {
  readonly pr: number | undefined;
  readonly queue: boolean;
  readonly note: string | undefined;
}

export const prIdentity: (environment: Environment) => PrIdentity = notImplemented;
