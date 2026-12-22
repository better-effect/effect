import { notImplemented } from '@better-effect/kernel';
import type { Finding, StageRow } from '../model/types.ts';

export const renderDiagnostics: (
  findings: readonly Finding[],
  stages: readonly StageRow[],
  now: number,
) => string = notImplemented;
