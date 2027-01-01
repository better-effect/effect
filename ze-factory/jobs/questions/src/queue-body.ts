import { notImplemented } from '@better-effect/kernel';
import type { WaitFacts } from './waits.ts';
export const QUEUE_PARTS = Object.freeze([
  'Questions',
  'A person acts',
  'Merges',
  'Escalations',
  'Outside events',
  'Answered, and the label stays',
  'No question on the issue',
] as const);
export type QueuePart = (typeof QUEUE_PARTS)[number];
export const WRITTEN = '';
export const ADVICE = '';
export const plainText: (text: string, max: number) => string = () => notImplemented();
export const sameQueue: (old: string, build: (at: string) => string) => boolean = () =>
  notImplemented();
export const queueBodyOf: (input: {
  readonly at: string;
  readonly waits: readonly WaitFacts[];
  readonly gates: readonly string[];
  readonly old: string;
}) => string = () => notImplemented();
