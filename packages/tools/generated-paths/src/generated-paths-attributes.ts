import { notImplemented } from '@better-effect/kernel';

export const GENERATOR_ATTRIBUTE = 'generator';

export const GATE_ATTRIBUTE = 'gate';

export interface GeneratedPattern {
  readonly pattern: string;
  readonly line: number;
  readonly generator: string | undefined;
  readonly gate: string | undefined;
  readonly problem: string | undefined;
}

export const parseGeneratedPatterns: (text: string) => readonly GeneratedPattern[] = notImplemented;
export const renderIgnoreBlock: (patterns: readonly GeneratedPattern[]) => readonly string[] =
  notImplemented;
