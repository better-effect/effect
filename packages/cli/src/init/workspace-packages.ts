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

// oxlint-disable-next-line @better-effect/no-repo-paths -- a marker file that the user project may hold
const PNPM_WORKSPACE_FILE = 'pnpm-workspace.yaml';

function unquote(value: string): string {
  const trimmed = value.trim();
  const quoted =
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'));
  return quoted ? trimmed.slice(1, -1) : trimmed;
}

function inlinePatterns(inline: string): readonly string[] {
  if (!inline.startsWith('[') || !inline.endsWith(']')) return [];
  return inline
    .slice(1, -1)
    .split(',')
    .map((entry) => unquote(entry.split('#', 1)[0]?.trim() ?? ''))
    .filter((entry) => entry !== '');
}

function blockPatterns(text: string, start: number): readonly string[] {
  const found: string[] = [];
  for (const line of text.slice(start).split('\n')) {
    if (/^\S/u.test(line) && line.trim() !== '') break;
    const item = /^\s+-\s*(.*?)\s*(?:#.*)?$/u.exec(line)?.[1];
    if (item !== undefined && item !== '') found.push(unquote(item));
  }
  return found;
}

function textPatterns(text: string): readonly string[] {
  const section = /^\s*packages\s*:\s*(.*)$/mu.exec(text);
  if (section === null) return [];
  const inline = section[1]?.trim() ?? '';
  if (inline.startsWith('[')) return inlinePatterns(inline);
  const direct =
    inline === '' || inline.startsWith('#') ? [] : [unquote(inline.split('#', 1)[0]?.trim() ?? '')];
  const start = section.index + section[0].length;
  return [...direct, ...blockPatterns(text, start)];
}

function manifestPatterns(manifest: Readonly<Record<string, unknown>>): readonly string[] {
  const workspaces = manifest['workspaces'];
  let values: readonly unknown[] = [];
  if (Array.isArray(workspaces)) values = workspaces;
  else if (isRecord(workspaces) && Array.isArray(workspaces['packages'])) {
    values = workspaces['packages'];
  }
  return values.filter((value): value is string => typeof value === 'string');
}

export const workspacePatterns = (
  manifest: Readonly<Record<string, unknown>>,
  workspaceText: string | undefined,
): readonly string[] =>
  workspaceText === undefined ? manifestPatterns(manifest) : textPatterns(workspaceText);

function fixedPart(pattern: string): string {
  const index = ['*', '!', '?', '{', '['].reduce((found, token) => {
    const next = pattern.indexOf(token);
    return next >= 0 && (found < 0 || next < found) ? next : found;
  }, -1);
  return index < 0 ? pattern : pattern.slice(0, index).replace(/\/$/u, '');
}

function safePattern(pattern: string): boolean {
  return (
    !pattern.startsWith('/') &&
    !pattern.split('/').includes('..') &&
    !pattern.includes('{') &&
    !pattern.includes('}') &&
    !pattern.includes('[') &&
    !pattern.includes(']')
  );
}

function isAppFolder(folder: string): boolean {
  return APP_FOLDERS.has(posix.basename(posix.dirname(folder)));
}

function directoryPath(cwd: string, folder: string): string {
  return join(cwd, ...folder.split('/'));
}

function matchesPattern(folder: string, patterns: readonly string[]): boolean {
  const includes = patterns.some(
    (pattern) => !pattern.startsWith('!') && safePattern(pattern) && matchesGlob(folder, pattern),
  );
  const excludes = patterns.some(
    (pattern) =>
      pattern.startsWith('!') &&
      safePattern(pattern.slice(1)) &&
      matchesGlob(folder, pattern.slice(1)),
  );
  return includes && !excludes;
}

function isSkipped(name: string): boolean {
  return name.startsWith('.') || SKIPPED_DIRECTORIES.has(name);
}

const walkWorkspace = (
  cwd: string,
  patterns: readonly string[],
  folders: Set<string>,
  absolute: string,
  relative: string,
  ports: Ports,
): Op<void> =>
  op('walkWorkspace')(async (ctx): Promise<void> => {
    const listed = await attempt(async () => await ports.fs.list(absolute));
    if (listed.kind !== 'ok') return;
    for (const name of [...listed.value].toSorted()) {
      if (isSkipped(name)) continue;
      const folder = relative === '' ? name : posix.join(relative, name);
      const path = directoryPath(cwd, folder);
      if (matchesPattern(folder, patterns) && (await ports.fs.exists(join(path, 'package.json')))) {
        folders.add(folder);
      }
      await ctx.use(walkWorkspace(cwd, patterns, folders, path, folder, ports));
    }
  });

export const readWorkspacePackages = (
  cwd: string,
  patterns: readonly string[],
  ports: Ports,
): Op<readonly WorkspacePackage[]> =>
  op('readWorkspacePackages')(async (ctx): Promise<readonly WorkspacePackage[]> => {
    const folders = new Set<string>();
    for (const pattern of patterns) {
      if (pattern.startsWith('!') || !safePattern(pattern)) continue;
      const root = fixedPart(pattern);
      const first = root.split('/')[0] ?? '';
      if (root === '' || first.startsWith('.') || SKIPPED_DIRECTORIES.has(first)) continue;
      await ctx.use(walkWorkspace(cwd, patterns, folders, directoryPath(cwd, root), root, ports));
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
