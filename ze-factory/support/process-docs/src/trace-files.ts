import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { listEntries, parseJson, readText } from '@better-effect/tools-io';
import type { ToolIoError } from '@better-effect/tools-io';
import path from 'node:path';
import type { ProcessLayout } from './layout.ts';
import { pathsIn } from './trace.ts';
import type { Read } from './trace.ts';

export function readsOfLog(session: string, text: string, layout: ProcessLayout): readonly Read[] {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      const event = parseJson(line);
      return event.kind === 'ok' ? pathsIn(event.value, layout) : [];
    })
    .map((named) => ({ session, path: named }));
}

export function readSessionLogs(
  folder: string,
  layout: ProcessLayout,
): SyncResult<readonly Read[], ToolIoError> {
  const entries = listEntries(folder);
  if (entries.kind !== 'ok') return entries;
  const reads: Read[] = [];
  for (const entry of entries.value.filter((item) => item.kind === 'file')) {
    const text = readText(path.join(folder, entry.name));
    if (text.kind !== 'ok') return text;
    reads.push(...readsOfLog(entry.name, text.value, layout));
  }
  return ok(reads);
}
