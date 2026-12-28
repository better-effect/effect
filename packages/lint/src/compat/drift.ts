import { notImplemented } from '@better-effect/kernel';
import type { PresetRules } from '../presets.ts';
import type { CompatPiece } from './table.ts';

export interface CompatDriftFinding {
  readonly row: string;
  readonly part: 'rule-name' | 'generated-row' | 'marker' | 'rule' | 'preset' | 'doc-page';
  readonly message: string;
}

export interface CompatDriftInput {
  readonly rows: readonly CompatPiece[];
  readonly generated: string;
  readonly ruleIds: readonly string[];
  readonly preset: PresetRules;
  readonly guideBlock: string;
}

export const compatDrift: (input: CompatDriftInput) => readonly CompatDriftFinding[] =
  notImplemented;
