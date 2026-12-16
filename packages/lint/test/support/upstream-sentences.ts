import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const MIN_SENTENCE_LENGTH = 40;

export function normaliseSentence(line: string): string {
  return line.trim().replaceAll(/\s+/g, ' ').replaceAll(/["`]/g, "'").replace(/[;,]$/, '');
}

export function sentencesUnder(root: string): ReadonlySet<string> {
  const found = new Set<string>();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    for (const line of readFileSync(join(entry.parentPath, entry.name), 'utf8').split('\n')) {
      const sentence = normaliseSentence(line);
      if (sentence.length >= MIN_SENTENCE_LENGTH) found.add(sentence);
    }
  }
  return found;
}
