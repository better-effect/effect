import { notImplemented } from '@better-effect/kernel';
import type { FixMessagePlugin } from '@better-effect/lint';
import type { CheckFinding } from '../types.ts';

export const fixMessageFindings: (plugin?: FixMessagePlugin) => Promise<readonly CheckFinding[]> =
  notImplemented;
