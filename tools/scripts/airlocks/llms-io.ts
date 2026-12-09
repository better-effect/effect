import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { settleSync } from '@better-effect/kernel';

export function readText(file: string): string {
  return readFileSync(file, 'utf8');
}

export function readBytes(file: string): Buffer | undefined {
  const read = settleSync(() => readFileSync(file));
  return read.kind === 'ok' ? read.value : undefined;
}

export function makeFolder(folder: string): void {
  mkdirSync(folder, { recursive: true });
}

export function writeOutput(file: string, content: string | Buffer): void {
  writeFileSync(file, content);
}
