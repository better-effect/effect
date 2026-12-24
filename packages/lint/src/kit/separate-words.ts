import { notImplemented } from '@better-effect/kernel';

interface TextEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export const separateWords: <Edited extends TextEdit>(
  source: string,
  edits: readonly Edited[],
) => Edited[] = notImplemented;
