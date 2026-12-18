import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../../../../..');
const TABLE_FILES = Object.freeze([
  'ai-sdlc/common-knowledge/states/transition-table.md',
  'ai-sdlc/common-knowledge/states/transition-table-green-to-merge.md',
]);

export function realText(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

export function realTables(): readonly string[] {
  return TABLE_FILES.map(realText);
}
