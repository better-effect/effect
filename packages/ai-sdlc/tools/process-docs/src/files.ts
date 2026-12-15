import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { listEntries, readText } from '@better-effect/tools-io';
import type { ToolIoError } from '@better-effect/tools-io';
import path from 'node:path';
import { AGENTS, PROCESS_FOLDER } from './model.ts';
import type { ProcessDocs } from './model.ts';

const DOC_EXTENSION = '.md';

type Step<A> = SyncResult<A, ToolIoError>;

function listDocs(root: string, folder: string): Step<readonly string[]> {
  const entries = listEntries(path.join(root, folder));
  if (entries.kind !== 'ok') return entries;
  const out: string[] = [];
  for (const entry of entries.value) {
    const relative = `${folder}/${entry.name}`;
    if (entry.kind === 'directory') {
      const nested = listDocs(root, relative);
      if (nested.kind !== 'ok') return nested;
      out.push(...nested.value);
    } else if (entry.name.endsWith(DOC_EXTENSION)) {
      out.push(relative);
    }
  }
  return ok(out.toSorted());
}

export function readProcessDocs(root: string): Step<ProcessDocs> {
  const files = listDocs(root, PROCESS_FOLDER);
  if (files.kind !== 'ok') return files;
  const docs = new Map<string, string>();
  for (const file of [AGENTS, ...files.value]) {
    const text = readText(path.join(root, file));
    if (text.kind !== 'ok') return text;
    docs.set(file, text.value);
  }
  return ok(docs);
}
