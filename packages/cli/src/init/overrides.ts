import type { DetectionId } from './detect.ts';

export const INIT_OVERRIDE_KEY = 'better-effect';

export type InitOverrides = Readonly<Partial<Record<DetectionId, string>>>;

export interface ReadOverrides {
  readonly overrides: InitOverrides;
  readonly problems: readonly string[];
}

export function readInitOverrides(manifest: Readonly<Record<string, unknown>>): ReadOverrides {
  throw notImplemented(manifest);
}
