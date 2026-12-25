import { notImplemented } from '@better-effect/kernel';

export const REQUIRED_LINES: readonly string[] = Object.freeze([
  'Who',
  'What',
  'Where',
  'When',
  'Why',
  'How',
]);

export interface PlanProblem {
  readonly line: number;
  readonly guide: 'plan' | 'block';
  readonly message: readonly string[];
}

export interface PlanLine {
  readonly number: number;
  readonly text: string;
}

export interface FileBlock {
  readonly name: string;
  readonly line: number;
  readonly lines: readonly PlanLine[];
}

export interface Criterion {
  readonly line: number;
  readonly text: string;
}

export const outsideFences: (text: string) => readonly PlanLine[] = notImplemented;
export const fileBlocks: (lines: readonly PlanLine[]) => readonly FileBlock[] = notImplemented;
export const missingLines: (block: FileBlock) => readonly string[] = notImplemented;
export const criteria: (lines: readonly PlanLine[]) => readonly Criterion[] = notImplemented;
export const missingWords: (criterion: Criterion) => readonly string[] = notImplemented;
export const placeholderLines: (lines: readonly PlanLine[]) => readonly PlanLine[] = notImplemented;
