import { notImplemented } from '@better-effect/kernel';
import type { ModuleFate } from '../mapping.ts';

export const SUBPATH_FATES: readonly ModuleFate[] = Object.freeze([]);

export const subpathFateOf: (module: string) => ModuleFate | undefined = notImplemented;
