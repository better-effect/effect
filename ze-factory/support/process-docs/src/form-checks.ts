import { notImplemented } from '@better-effect/kernel';

export interface FolderFiles {
  readonly folder: string;
  readonly files: readonly string[];
}

type TextCheck = (file: string, text: string) => readonly string[];

export const titleProblems: TextCheck = notImplemented;
export const routeTitleProblems: TextCheck = notImplemented;
export const tableProblems: TextCheck = notImplemented;
export const nameProblems: (file: string) => readonly string[] = notImplemented;
export const stepNumberProblems: TextCheck = notImplemented;
export const emptyDoProblems: TextCheck = notImplemented;
export const flowTagProblems: TextCheck = notImplemented;
export const pathProblems: (file: string, text: string, input: FolderFiles) => readonly string[] =
  notImplemented;
