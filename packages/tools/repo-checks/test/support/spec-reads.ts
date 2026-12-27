import path from 'node:path';

export interface SourceFiles {
  readonly has: (file: string) => boolean;
  readonly textOf: (file: string) => string;
}

export interface FileRead {
  readonly by: string;
  readonly file: string;
}

const MODULE = /\.[cm]?tsx?$/u;

function relativeReads(file: string, text: string): readonly string[] {
  const specifier =
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\bnew URL\(\s*)['"](?<to>\.{1,2}\/[^'"]+)['"]/gu;
  return [...text.matchAll(specifier)].map((match) =>
    path.posix.join(path.posix.dirname(file), match.groups?.['to'] ?? ''),
  );
}

function rootReads(text: string): readonly string[] {
  const joined =
    /\b(?:join|resolve)\(\s*(?:[A-Z_]*(?:ROOT|REPO|REPOSITORY)[A-Z_]*|root)\s*,\s*['"](?<to>[^'"]+)['"]\s*,?\s*\)/gu;
  return [...text.matchAll(joined)].map((match) =>
    path.posix.normalize(match.groups?.['to'] ?? ''),
  );
}

export function readsOf(file: string, files: SourceFiles): readonly string[] {
  const text = files.textOf(file);
  const named = [...relativeReads(file, text), ...rootReads(text)];
  return [...new Set(named)].filter((read) => files.has(read));
}

export function readsBehind(starts: readonly string[], files: SourceFiles): readonly FileRead[] {
  const seen = new Set(starts);
  const found: FileRead[] = [];
  const waiting = [...starts];
  for (let by = waiting.pop(); by !== undefined; by = waiting.pop()) {
    if (!MODULE.test(by)) continue;
    for (const file of readsOf(by, files)) {
      if (seen.has(file)) continue;
      seen.add(file);
      waiting.push(file);
      found.push({ by, file });
    }
  }
  return found;
}
