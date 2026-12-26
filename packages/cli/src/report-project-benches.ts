import { notImplemented } from '@better-effect/kernel';

export const projectBenchLines: (
  harness: Readonly<Record<string, unknown>> | undefined,
) => readonly string[] = notImplemented;

export const projectBenchSummary: (
  harness: Readonly<Record<string, unknown>> | undefined,
) => string | undefined = notImplemented;
