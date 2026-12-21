import { readFileSync } from 'node:fs';
import path from 'node:path';

export const RECORDED = path.resolve(import.meta.dirname, 'fixtures/recorded');

export function recordedRows(name: string): unknown {
  const rows: unknown = JSON.parse(readFileSync(path.join(RECORDED, name), 'utf8'));
  return rows;
}
