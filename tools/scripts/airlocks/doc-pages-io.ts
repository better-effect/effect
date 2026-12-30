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
import { errorMessage } from '@better-effect/kernel/guards';
import { EntryReadError, readPageSpecs } from '../doc-pages-exports.ts';
import { failing, readFailure } from '../doc-pages-model.ts';
import type { EntryRead, PageProblem } from '../doc-pages-model.ts';
import { PageTitleError, titleOf } from '../doc-pages-render.ts';

export type EntryKind = 'file' | 'folder' | 'link' | 'other';

export interface EntryStat {
  readonly kind: EntryKind;
  readonly links: number;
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
      if (info === undefined) return undefined;
      let kind: EntryKind = 'other';
      if (info.isSymbolicLink()) kind = 'link';
      else if (info.isDirectory()) kind = 'folder';
      else if (info.isFile()) kind = 'file';
      return { kind, links: info.nlink };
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

export function makeFolder(directory: string): SyncResult<void, PageProblem> {
  return airlockSync(
    () => {
      mkdirSync(directory, { recursive: true });
    },
    (thrown) => failing(errorMessage(thrown)),
  );
}

export function writeText(file: string, text: string): SyncResult<void, PageProblem> {
  return airlockSync(
    () => {
      writeFileSync(file, text);
    },
    (thrown) => failing(errorMessage(thrown)),
  );
}

export function removeFile(file: string): SyncResult<void, PageProblem> {
  return airlockSync(
    () => {
      rmSync(file);
    },
    (thrown) => failing(errorMessage(thrown)),
  );
}
