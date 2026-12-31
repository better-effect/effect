import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding } from '../types.ts';
import { sha256 } from '../upgrade/files.ts';

interface RecordedFile {
  readonly file: string;
  readonly sha256After: string;
}

interface CheckedSources {
  readonly cwd: string;
  readonly files: readonly string[];
  readonly ports: Ports;
}

export const uneditedFileFindings = <Entry extends RecordedFile>(
  { cwd, files, ports }: CheckedSources,
  entries: readonly Entry[],
  findingsOf: (text: string, entry: Entry) => readonly CheckFinding[],
): Op<readonly CheckFinding[]> =>
  op('uneditedFileFindings')(async (): Promise<readonly CheckFinding[]> => {
    const listed = new Set(files);
    const found: CheckFinding[] = [];
    for (const entry of entries) {
      if (!listed.has(entry.file)) continue;
      const read = await attempt(async () => ports.fs.readText(join(cwd, entry.file)));
      if (read.kind !== 'ok' || sha256(read.value) !== entry.sha256After) continue;
      found.push(...findingsOf(read.value, entry));
    }
    return found;
  });
