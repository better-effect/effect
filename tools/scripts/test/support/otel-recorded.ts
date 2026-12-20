import { readFileSync } from 'node:fs';
import path from 'node:path';

export const RECORDED = path.resolve(
  import.meta.dirname,
  '../../../../ze-factory/adapters/telemetry/test/fixtures/recorded',
);

export function recordedText(name: string): string {
  return readFileSync(path.join(RECORDED, name), 'utf8');
}

export function recordedLines(name: string): readonly unknown[] {
  return recordedText(name)
    .split('\n')
    .filter((line) => line !== '')
    .map((line): unknown => JSON.parse(line));
}
