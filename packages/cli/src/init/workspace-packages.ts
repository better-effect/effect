import { join, matchesGlob, posix } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { SKIPPED_DIRECTORIES } from '../project.ts';
import type { Ports } from '../ports.ts';
import { isRecord } from '@better-effect/kernel/guards';

export interface WorkspacePackage {
  readonly folder: string;
  readonly name: string | undefined;
  readonly isApp: boolean;
}

export const APP_FOLDERS: ReadonlySet<string> = new Set(['apps', 'app']);

// oxlint-disable-next-line @better-effect/no-repo-paths -- a marker file in the user's project
const PNPM_WORKSPACE_FILE = 'pnpm-workspace.yaml';

function textPatterns(text: string): readonly string[] {
  const found: string[] = [];
  const section = /^\s*packages\s*:\s*(.*)$/m.exec(text);
  if (section === null) return found;
  const inline = section[1]?.trim() ?? '';
  if (inline.startsWith('[')) {
    if (!inline.includes(']')) return found;
    const body = inline.slice(1, inline.lastIndexOf(']'));
    for (const entry of body.split(',')) {
      const value = unquote(entry.split('#', 1)[0]?.trim() ?? '');
      if (value !== '') found.push(value);
    }
    return found;
  }
  if (inline !== '' && !inline.startsWith('#'))
    found.push(unquote(inline.split('#', 1)[0]?.trim() ?? ''));
  const after = text.slice((section.index ?? 0) + section[0].length);
  for (const line of after.split('\n')) {
    if (/^\S/.test(line) && line.trim() !== '') break;
    const item = /^\s+-\s*(.*?)\s*(?:#.*)?$/.exec(line)?.[1];
    if (item !== undefined && item !== '') found.push(unquote(item));
  }
  return found;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  return (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
    ? trimmed.slice(1, -1)
    : trimmed;
}

function manifestPatterns(manifest: Readonly<Record<string, unknown>>): readonly string[] {
  const workspaces = manifest['workspaces'];
  const values = Array.isArray(workspaces)
    ? workspaces
    : isRecord(workspaces) && Array.isArray(workspaces['packages'])
      ? workspaces['packages']
      : [];
  return values.filter((value): value is string => typeof value === 'string');
}

export const workspacePatterns = (
  manifest: Readonly<Record<string, unknown>>,
  workspaceText: string | undefined,
): readonly string[] =>
  workspaceText === undefined ? manifestPatterns(manifest) : textPatterns(workspaceText);

function fixedPart(pattern: string): string {
  const index = pattern.search(/[*!?{\[]/u);
  return index < 0 ? pattern : pattern.slice(0, index).replace(/\/$/u, '');
}

function safePattern(pattern: string): boolean {
  return (
    !pattern.startsWith('/') && !pattern.split('/').includes('..') && !/[{}\[\]]/u.test(pattern)
  );
}

function isAppFolder(folder: string): boolean {
  return APP_FOLDERS.has(posix.basename(posix.dirname(folder)));
}

function directoryPath(cwd: string, folder: string): string {
  return join(cwd, ...folder.split('/'));
}

export const readWorkspacePackages = (
  cwd: string,
  patterns: readonly string[],
  ports: Ports,
): Op<readonly WorkspacePackage[]> =>
  op('readWorkspacePackages')(async (): Promise<readonly WorkspacePackage[]> => {
    const folders = new Set<string>();
    const walk = async (absolute: string, relative: string): Promise<void> => {
      const listed = await attempt(async () => ports.fs.list(absolute));
      if (listed.kind !== 'ok') return;
      for (const name of [...listed.value].toSorted()) {
        if (name.startsWith('.') || SKIPPED_DIRECTORIES.has(name)) continue;
        const folder = relative === '' ? name : posix.join(relative, name);
        const path = directoryPath(cwd, folder);
        const includes = patterns.some(
          (pattern) =>
            !pattern.startsWith('!') && safePattern(pattern) && matchesGlob(folder, pattern),
        );
        const excludes = patterns.some(
          (pattern) =>
            pattern.startsWith('!') &&
            safePattern(pattern.slice(1)) &&
            matchesGlob(folder, pattern.slice(1)),
        );
        if (includes && !excludes) {
          if (await ports.fs.exists(join(path, 'package.json'))) folders.add(folder);
        }
        await walk(path, folder);
      }
    };
    for (const pattern of patterns) {
      if (pattern.startsWith('!') || !safePattern(pattern)) continue;
      const root = fixedPart(pattern);
      const first = root.split('/')[0] ?? '';
      if (root === '' || first.startsWith('.') || SKIPPED_DIRECTORIES.has(first)) continue;
      await walk(directoryPath(cwd, root), root);
    }
    const result: WorkspacePackage[] = [];
    for (const folder of [...folders].toSorted()) {
      const parsed = await attempt(async (): Promise<unknown> =>
        JSON.parse(await ports.fs.readText(join(directoryPath(cwd, folder), 'package.json'))),
      );
      const name =
        parsed.kind === 'ok' && isRecord(parsed.value) && typeof parsed.value['name'] === 'string'
          ? parsed.value['name']
          : undefined;
      result.push({ folder, name, isApp: isAppFolder(folder) });
    }
    return result;
  });

export { PNPM_WORKSPACE_FILE };
