import type { QueuePart } from './queue-body.ts';
export interface WaitFacts {
  readonly number: number;
  readonly url: string;
  readonly blocking: number;
  readonly part: QueuePart;
  readonly said: string;
  readonly more: readonly string[];
  readonly title: string;
  readonly unread?: boolean;
}
