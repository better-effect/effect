import { notImplemented } from '@better-effect/kernel';
import type { ImportExtension } from './types.ts';

export type AirlockTarget =
  | { readonly kind: 'folder'; readonly folder: string; readonly style: ImportExtension }
  | { readonly kind: 'inline'; readonly reason: string };

export const airlockTargetOf: (
  cwd: string,
  file: string,
  borders: readonly string[],
) => AirlockTarget = notImplemented;
