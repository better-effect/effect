import { isAbsolute, posix } from 'node:path';
import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import {
  BORDER_FOLDER,
  configuredRoot,
  foldersAbove,
  PACKAGE_MANIFEST,
  PROJECT_CONFIG,
  SOURCE_FOLDER,
  withoutJsoncExtras,
} from '../kit/airlock-border.ts';
import type { Border, Unreadable } from '../kit/airlock-border.ts';
import { absolutePath, resolvedPath } from '../kit/edges.ts';
import { hasEntry, parseJsonText, readProjectFile } from './project-files.ts';

type Settings = { readonly value: unknown } | { readonly unreadable: Unreadable };

function exists(path: string): SyncResult<boolean, never> {
  if (!isAbsolute(path)) return ok(false);
  const found = hasEntry(path);
  return ok(found.kind === 'ok' && found.value);
}

function folderWith(
  folders: readonly string[],
  name: string,
): SyncResult<string | undefined, never> {
  return ok(
    folders.find((folder) => {
      const found = exists(posix.join(folder, name));
      return found.kind === 'ok' && found.value;
    }),
  );
}

function sourceRoot(project: string, settings: unknown): SyncResult<string, never> {
  const configured = configuredRoot(project, settings);
  if (configured !== undefined) return ok(configured);
  const source = posix.join(project, SOURCE_FOLDER);
  const found = exists(source);
  return ok(found.kind === 'ok' && found.value ? source : project);
}

function readSettings(config: string, root: string): SyncResult<Settings, never> {
  const read = readProjectFile(config);
  const parsed =
    read.kind === 'ok' ? parseJsonText(withoutJsoncExtras(read.value ?? ''), config) : read;
  if (parsed.kind === 'ok') return ok({ value: parsed.value });
  const reason = parsed.kind === 'failure' ? parsed.error.message : String(parsed.defect);
  return ok({ unreadable: { config: posix.relative(root, config), reason } });
}

export function findBorder(
  filename: string,
  cwd: string,
  airlockDirs: readonly string[],
): SyncResult<Border, never> {
  const root = resolvedPath(cwd);
  const folders = foldersAbove(absolutePath(filename, cwd));
  const configured = folderWith(folders, PROJECT_CONFIG);
  if (configured.kind !== 'ok') return configured;
  const manifest = folderWith(folders, PACKAGE_MANIFEST);
  if (manifest.kind !== 'ok') return manifest;
  const project = configured.value ?? manifest.value ?? root;
  const settings =
    configured.value === undefined
      ? ok<Settings>({ value: undefined })
      : readSettings(posix.join(configured.value, PROJECT_CONFIG), root);
  if (settings.kind !== 'ok') return settings;
  if ('unreadable' in settings.value) {
    return ok({ borders: [...airlockDirs], unreadable: settings.value.unreadable });
  }
  const source = sourceRoot(project, settings.value.value);
  if (source.kind !== 'ok') return source;
  const detected = posix.join(source.value, BORDER_FOLDER);
  return ok({ borders: [posix.relative(root, detected), ...airlockDirs] });
}
