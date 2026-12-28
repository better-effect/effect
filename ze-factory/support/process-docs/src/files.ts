import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { listEntries, readText } from '@better-effect/tools-io';
import type { ToolIoError } from '@better-effect/tools-io';
import path from 'node:path';
import { JOB_DOCS } from './layout.ts';
import type { ProcessLayout } from './layout.ts';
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

function listJobDocs(root: string, jobs: string | undefined): Step<readonly string[]> {
  if (jobs === undefined) return ok([]);
  const entries = listEntries(path.join(root, jobs));
  if (entries.kind !== 'ok') return entries;
  const out: string[] = [];
  for (const entry of entries.value.filter(({ kind }) => kind === 'directory')) {
    const docs = listDocs(root, `${jobs}/${entry.name}/${JOB_DOCS}`);
    if (docs.kind !== 'ok') return docs;
    out.push(...docs.value);
  }
  return ok(out.toSorted());
}

export function readProcessDocs(root: string, layout: ProcessLayout): Step<ProcessDocs> {
  const files = listDocs(root, layout.folder);
  if (files.kind !== 'ok') return files;
  const jobFiles = listJobDocs(root, layout.jobs);
  if (jobFiles.kind !== 'ok') return jobFiles;
  const docs = new Map<string, string>();
  for (const file of [layout.entry, ...files.value, ...jobFiles.value]) {
    const text = readText(path.join(root, file));
    if (text.kind !== 'ok') return text;
    docs.set(file, text.value);
  }
  return ok(docs);
}
