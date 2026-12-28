export const SKIP_CODES = Object.freeze([
  'live-claim',
  'claim-ref',
  'stage-moved',
  'wait-owner',
  'blocker',
  'blocked-decision',
  'vendor-rule',
  'cooldown',
  'process-polish',
  'not-pickable',
  'unknown',
  'empty-list',
  'flow-limit',
] as const);

export type SkipCode = (typeof SKIP_CODES)[number];

export interface Skip {
  readonly code: SkipCode;
  readonly why: string;
}

export function isSkipCode(text: string): text is SkipCode {
  return SKIP_CODES.some((code) => code === text);
}

export function skipOf(code: SkipCode, why: string): Skip {
  return { code, why };
}
