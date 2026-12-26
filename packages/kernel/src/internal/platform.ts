import { notImplemented } from '../not-implemented.ts';

type PlatformFeature =
  | 'AbortController'
  | 'AbortSignal.any'
  | 'AbortSignal.prototype.throwIfAborted';

export const requireFeature: (feature: PlatformFeature, neededBy: string) => void = notImplemented;
