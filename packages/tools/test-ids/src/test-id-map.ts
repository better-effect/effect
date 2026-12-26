import { notImplemented } from '@better-effect/kernel';

export interface TestIdMention {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly kind: 'title' | 'harness';
  readonly proves: boolean;
}

export interface TestCase {
  readonly id: string;
  readonly title: string;
  readonly file: string;
  readonly line: number;
}

export interface SpecChange {
  readonly before: readonly TestCase[];
  readonly after: readonly TestCase[];
  readonly others: readonly TestCase[];
}

export interface DuplicateTestId {
  readonly added: TestCase;
  readonly other: TestCase;
}

export const scanTestIds: (
  source: string,
  file: string,
  harness: string,
) => readonly TestIdMention[] = notImplemented;

export const caseIdOf: (title: string) => string | undefined = notImplemented;

export const testCasesOf: (text: string, file: string) => readonly TestCase[] = notImplemented;

export const duplicateTestIds: (change: SpecChange) => readonly DuplicateTestId[] = notImplemented;

export const formatDuplicate: (duplicate: DuplicateTestId) => string = notImplemented;
