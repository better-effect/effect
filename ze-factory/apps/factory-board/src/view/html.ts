import { notImplemented } from '@better-effect/kernel';

export const escapeHTML: (text: string) => string = notImplemented;

export const link: (url: string, text: string) => string = notImplemented;

export const table: (headers: readonly string[], rows: readonly (readonly string[])[]) => string =
  notImplemented;

export const durationText: (ms: number) => string = notImplemented;

export const countdownText: (untilMs: number, now: number) => string = notImplemented;

export const ageText: (sinceMs: number, now: number) => string = notImplemented;

export const digits: (count: number) => string = notImplemented;
