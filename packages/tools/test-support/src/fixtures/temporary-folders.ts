import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pid } from 'node:process';

const prefixOf = (group: string): string => `${group}-${String(pid)}-`;

export function temporaryFolder(group: string): string {
  return mkdtempSync(path.join(tmpdir(), prefixOf(group)));
}

export function removeTemporaryFolders(group: string): void {
  const prefix = prefixOf(group);
  const stale = readdirSync(tmpdir()).filter((name) => name.startsWith(prefix));
  for (const name of stale) rmSync(path.join(tmpdir(), name), { recursive: true, force: true });
}
