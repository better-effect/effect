import { notImplemented } from '@better-effect/kernel';

export interface GenerateOptions {
  readonly root: string;
  readonly ruleFolders: readonly string[];
}

export const generateCatalogue: (options: GenerateOptions) => Promise<string> = notImplemented;

export const ruleFoldersWithRow: (rulesDir: string) => readonly string[] = notImplemented;
