import { NamedError, notImplemented } from '@better-effect/kernel';
import type { CompatPiece } from './table.ts';

export class CompatGenerateError extends NamedError('CompatGenerateError')<{
  readonly message: string;
}> {}

export interface CompatGenerateInput {
  readonly rows: readonly CompatPiece[];
  readonly handWrittenIds: readonly string[];
  readonly markerIds: readonly string[];
}

export interface CompatOutput {
  readonly generated: string;
  readonly guideBlock: string;
}

export interface CompatPieceTexts {
  readonly ruleName: string;
  readonly row: string;
  readonly marker: string;
  readonly docSection: string;
}

export const generateCompat: (input: CompatGenerateInput) => CompatOutput = notImplemented;

export const renderPiece: (row: CompatPiece) => CompatPieceTexts = notImplemented;

export const renderShared: () => string = notImplemented;

export const markerIDsIn: (source: string) => readonly string[] = notImplemented;
