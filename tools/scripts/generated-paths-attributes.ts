export const GENERATOR_ATTRIBUTE = 'generator';

export const GATE_ATTRIBUTE = 'gate';

export interface GeneratedPattern {
  readonly pattern: string;
  readonly line: number;
  readonly generator: string | undefined;
  readonly gate: string | undefined;
  readonly problem: string | undefined;
}

export function parseGeneratedPatterns(text: string): readonly GeneratedPattern[] {
  // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub that GREEN replaces (#1481)
  throw notImplemented(text);
}

export function renderIgnoreBlock(patterns: readonly GeneratedPattern[]): readonly string[] {
  // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub that GREEN replaces (#1481)
  throw notImplemented(patterns);
}
