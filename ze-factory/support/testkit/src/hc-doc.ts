import { readFileSync } from 'node:fs';
import path from 'node:path';

export function hcDocFile(): string {
  return path.join(import.meta.dirname, 'hc-openrpc.json');
}

export const FULL_DOC: unknown = Object.freeze(JSON.parse(readFileSync(hcDocFile(), 'utf8')));
