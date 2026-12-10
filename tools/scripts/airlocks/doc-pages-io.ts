import type { Stats } from 'node:fs';
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { airlockSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { errorCode } from '@better-effect/kernel/guards';
import { EntryReadError, readPageSpecs } from '../doc-pages-exports.ts';
import type { EntryRead, PageProblem } from '../doc-pages-model.ts';
import { PageTitleError, titleOf } from '../doc-pages-render.ts';

export type EntryKind = 'file' | 'folder' | 'link' | 'other';

export interface EntryStat {
  readonly kind: EntryKind;
  readonly links: number;
}

const SYSTEM_CALL_FIELD = 'syscall';

function failing(message: string): PageProblem {
  return { message, failing: true };
}

function systemErrorCode(thrown: unknown): string | undefined {
  return thrown instanceof Error && SYSTEM_CALL_FIELD in thrown ? errorCode(thrown) : undefined;
}

function readFailure(folder: string, file: string): (thrown: unknown) => PageProblem | undefined {
  return (thrown) => {
    const code = systemErrorCode(thrown);
    return code === undefined ? undefined : failing(`${folder}: cannot read ${file} (${code})`);
  };
}

function kindOf(info: Stats): EntryKind {
  if (info.isSymbolicLink()) return 'link';
  if (info.isDirectory()) return 'folder';
  return info.isFile() ? 'file' : 'other';
}

export function readText(folder: string, file: string): SyncResult<string, PageProblem> {
  return airlockSync(() => readFileSync(file, 'utf8'), readFailure(folder, file));
}

export function listFolder(
  folder: string,
  directory: string,
): SyncResult<readonly string[], PageProblem> {
  return airlockSync(() => readdirSync(directory).toSorted(), readFailure(folder, directory));
}

export function statEntry(
  folder: string,
  file: string,
): SyncResult<EntryStat | undefined, PageProblem> {
  return airlockSync(
    () => {
      const info = lstatSync(file, { throwIfNoEntry: false });
      return info === undefined ? undefined : { kind: kindOf(info), links: info.nlink };
    },
    readFailure(folder, file),
  );
}

export function realPathOf(folder: string, file: string): SyncResult<string, PageProblem> {
  return airlockSync(() => realpathSync(file), readFailure(folder, file));
}

export function readEntry(
  packageDir: string,
  entryFile: string,
): SyncResult<EntryRead, PageProblem> {
  return airlockSync(
    () => readPageSpecs(packageDir, entryFile),
    (thrown) => (thrown instanceof EntryReadError ? failing(thrown.message) : undefined),
  );
}

export function readTitle(
  folder: string,
  file: string,
  text: string,
): SyncResult<string, PageProblem> {
  return airlockSync(
    () => titleOf(text),
    (thrown) =>
      thrown instanceof PageTitleError
        ? failing(`${folder}: docs/${file} has no title line`)
        : undefined,
  );
}

export function makeFolder(directory: string): void {
  mkdirSync(directory, { recursive: true });
}

export function writeText(file: string, text: string): void {
  writeFileSync(file, text);
}

export function removeFile(file: string): void {
  rmSync(file);
}
