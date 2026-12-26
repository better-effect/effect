import { notImplemented } from '@better-effect/kernel';

export interface QuestionEntry {
  readonly newest: number;
  readonly at: number;
  issued: number;
}

export interface QuestionRows {
  readonly get: (queue: number) => QuestionEntry | undefined;
  readonly set: (queue: number, entry: QuestionEntry) => void;
}

export function newQuestionRows(): QuestionRows {
  return notImplemented();
}
