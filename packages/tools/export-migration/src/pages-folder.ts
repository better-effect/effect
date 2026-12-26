import type { PlatformPath } from 'node:path';
import { notImplemented } from '@better-effect/kernel';

export const takesAway: (
  root: string,
  folder: string,
  places: readonly string[],
  paths?: PlatformPath,
) => boolean = notImplemented;
