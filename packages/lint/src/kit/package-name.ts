import { posix } from 'node:path';
import { parseJsonText, readProjectFile } from '../airlocks/project-files.ts';
import { isRecord } from './ast.ts';

const MANIFEST = 'package.json';

function nameIn(manifest: string): string | undefined {
  const read = readProjectFile(manifest);
  if (read.kind !== 'ok' || read.value === undefined) return undefined;
  const parsed = parseJsonText(read.value, manifest);
  const name = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['name'] : undefined;
  return typeof name === 'string' ? name : undefined;
}

function hasManifest(folder: string): boolean {
  const read = readProjectFile(posix.join(folder, MANIFEST));
  return read.kind === 'ok' && read.value !== undefined;
}

export function packageNameOf(file: string): string | undefined {
  let folder = posix.dirname(file.replaceAll('\\', '/'));
  while (!hasManifest(folder)) {
    const parent = posix.dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
  return nameIn(posix.join(folder, MANIFEST));
}
