export interface BannedWord {
  readonly word: string;
  readonly fix: string;
  readonly allowedPhrases: readonly string[];
}

export interface Finding {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly word: string;
  readonly fix: string;
}

export interface ScanOptions {
  readonly root: string;
  readonly today: string;
}

/** Allow-list file, relative to the scanned root. */
export const ALLOW_LIST_FILE = 'tools/scripts/banned-words-allow.json';

export const BANNED_WORDS: readonly BannedWord[] = [];

export function scan(options: ScanOptions): readonly Finding[] {
  throw new Error(`not implemented: ${options.root}`);
}

export function main(args: readonly string[], cwd: string, today = ''): Promise<number> {
  throw new Error(`not implemented: ${[...args, cwd, today].join(' ')}`);
}
