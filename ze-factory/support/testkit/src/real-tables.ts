import { readFileSync } from 'node:fs';
import path from 'node:path';

const PROCESS_FOLDER = 'ai-sdlc';
const TABLE_FILES: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(['common-knowledge', 'states', 'transition-table.md']),
  Object.freeze(['common-knowledge', 'states', 'transition-table-green-to-merge.md']),
]);

export function realText(...segments: readonly string[]): string {
  return readFileSync(
    path.join(import.meta.dirname, '../../../..', PROCESS_FOLDER, ...segments),
    'utf8',
  );
}

export function realTables(): readonly string[] {
  return TABLE_FILES.map((segments) => realText(...segments));
}
