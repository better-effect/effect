import { join, matchesGlob, posix } from 'node:path';
import { causeOf, op, panic, settle, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { isMissingPath } from '../node-support.ts';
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

function withoutComment(line: string): string {
  let quote = '';
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote !== '') {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '#' && (index === 0 || /\s/u.test(line[index - 1] ?? ''))) {
      return line.slice(0, index).trimEnd();
    }
  }
  return line.trimEnd();
}

const ENTRY = Object.freeze(/^(?:'([^']*)'|"([^"]*)"|([^,'"[\]{}&|>]+))$/u);

function entryOf(text: string): string | undefined {
  const match = ENTRY.exec(text.trim());
  const plain = match?.[3];
  if (plain !== undefined && /^(?:\*[a-zA-Z0-9_-]+$|[-?](?:\s|$))|:(?:\s|$)/u.test(plain)) {
    return undefined;
  }
  return match?.[1] ?? match?.[2] ?? plain;
}

function flowPatterns(flow: string): readonly string[] | undefined {
  if (!flow.endsWith(']')) return undefined;
  const items = flow.slice(1, -1).trim().replace(/,$/u, '');
  if (items === '') return [];
  const token = /\s*('[^']*'|"[^"]*"|[^,'"]+)\s*(?:,|$)/uy;
  const result: string[] = [];
  while (token.lastIndex < items.length) {
    const entry = entryOf(token.exec(items)?.[1] ?? '');
    if (entry === undefined) return undefined;
    result.push(entry);
  }
  return result;
}

function blockPatterns(lines: readonly string[], indent: number): readonly string[] | undefined {
  const result: string[] = [];
  let itemIndent: number | undefined;
  for (const line of lines) {
    const text = line.trim();
    const spaces = line.length - line.trimStart().length;
    if (spaces <= indent && !text.startsWith('-')) break;
    itemIndent ??= spaces;
    if (spaces !== itemIndent || !/^-\s/u.test(text)) return undefined;
    const entry = entryOf(text.slice(1));
    if (entry === undefined) return undefined;
    result.push(entry);
  }
  return result;
}

function sectionPatterns(lines: readonly string[], start: number): readonly string[] | undefined {
  const header = lines[start] ?? '';
  const indent = header.length - header.trimStart().length;
  const rest = lines.slice(start + 1).filter((line) => line !== '');
  const inline = header.slice(header.indexOf(':') + 1).trim();
  if (inline !== '' && !inline.startsWith('[')) return undefined;
  if (inline === '' && rest[0]?.trimStart().startsWith('[') !== true) {
    return blockPatterns(rest, indent);
  }
  const flow = [inline, ...rest];
  const end = flow.findIndex((part) => part.endsWith(']'));
  return end < 0
    ? undefined
    : flowPatterns(
        flow
          .slice(0, end + 1)
          .join(' ')
          .trim(),
      );
}

function textPatterns(text: string, problems?: string[]): readonly string[] {
  const lines = text.split(/\r?\n/u).map(withoutComment);
  const first = lines.find((line) => line !== '' && line.trim() !== '---') ?? '';
  const indent = first.length - first.trimStart().length;
  const headers = lines.flatMap((line, index) =>
    line.length - line.trimStart().length === indent && /^packages\s*:/u.test(line.trimStart())
      ? [index]
      : [],
  );
  const start = headers[0];
  if (start === undefined) return [];
  const entries = headers.length === 1 ? sectionPatterns(lines, start) : undefined;
  if (entries !== undefined) return entries.filter((entry) => entry !== '');
  problems?.push(
    `${PNPM_WORKSPACE_FILE}:${String(start + 1)}: invalid or unsupported packages list`,
  );
  return [];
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
  problems?: string[],
): readonly string[] =>
  workspaceText === undefined ? manifestPatterns(manifest) : textPatterns(workspaceText, problems);

function isSkipped(name: string): boolean {
  return name === '' || name.startsWith('.') || SKIPPED_DIRECTORIES.has(name);
}

function normalizedPattern(value: string): string | undefined {
  const negative = value.startsWith('!');
  const raw = negative ? value.slice(1) : value;
  const pattern = raw.replace(/^(?:\.\/)+/u, '').replace(/\/+$/u, '');
  if (/[\\:{}[\]()!]/u.test(pattern) || pattern.split('/').some(isSkipped)) return undefined;
  return negative ? `!${pattern}` : pattern;
}

export function workspaceGlobs(patterns: readonly string[]): readonly string[] {
  return patterns.flatMap((pattern) => normalizedPattern(pattern) ?? []);
}

export function coversFolder(folder: string, patterns: readonly string[]): boolean {
  const included = patterns.some(
    (pattern) => !pattern.startsWith('!') && matchesGlob(folder, pattern),
  );
  return (
    included &&
    !patterns.some((pattern) => pattern.startsWith('!') && matchesGlob(folder, pattern.slice(1)))
  );
}

function isAppFolder(folder: string): boolean {
  return folder
    .split('/')
    .slice(0, -1)
    .some((part) => APP_FOLDERS.has(part));
}

function directoryPath(cwd: string, folder: string): string {
  return join(cwd, ...folder.split('/'));
}

interface WorkspaceWalk {
  readonly cwd: string;
  readonly root: string;
  readonly patterns: readonly string[];
  readonly folders: Set<string>;
  readonly listings: Map<string, readonly string[]>;
  readonly ports: Ports;
}

function isWorkspaceFolder(
  folder: string,
  names: readonly string[],
  patterns: readonly string[],
): boolean {
  return folder !== '' && names.includes('package.json') && coversFolder(folder, patterns);
}

const namesOf = (walk: WorkspaceWalk, folder: string): Op<readonly string[]> =>
  op('workspaceNames')(async (ctx): Promise<readonly string[]> => {
    const { cwd, root, ports } = walk;
    const path = directoryPath(cwd, folder);
    const listed = await ctx.use(
      settle(op('listWorkspaceFolder')(async () => await ports.fs.list(path))),
    );
    if (listed.kind === 'aborted') return panic(listed.reason);
    if (listed.kind !== 'ok') {
      const problem = causeOf(listed);
      if (isMissingPath(problem)) return [];
      return panic(problem);
    }
    if (ports.fs.realpath !== undefined && (await ports.fs.realpath(path)) !== join(root, folder)) {
      return [];
    }
    return listed.value;
  });

const walkWorkspace = (walk: WorkspaceWalk, folder: string, depth: number): Op<void> =>
  op('walkWorkspace')(async (ctx): Promise<void> => {
    const { folders, listings, patterns } = walk;
    const names = listings.get(folder) ?? (await ctx.use(namesOf(walk, folder)));
    listings.set(folder, names);
    if (isWorkspaceFolder(folder, names, patterns)) folders.add(folder);
    if (depth === 0) return;
    for (const name of names) {
      if (isSkipped(name) || /[/\\]/u.test(name)) continue;
      await ctx.use(walkWorkspace(walk, posix.join(folder, name), depth - 1));
    }
  });

function walkStarts(globs: readonly string[]): ReadonlyMap<string, number> {
  const starts = new Map<string, number>();
  for (const pattern of globs) {
    if (pattern.startsWith('!')) continue;
    const parts = pattern.split('/');
    const wildcard = parts.findIndex((part) => /[*?]/u.test(part));
    const prefix = wildcard < 0 ? pattern : parts.slice(0, wildcard).join('/');
    const depth = wildcard < 0 ? 0 : parts.length - wildcard;
    const limit = parts.includes('**') ? Infinity : depth;
    starts.set(prefix, Math.max(starts.get(prefix) ?? 0, limit));
  }
  return starts;
}

const workspaceFolders = (
  cwd: string,
  patterns: readonly string[],
  ports: Ports,
): Op<readonly string[]> =>
  op('workspaceFolders')(async (ctx): Promise<readonly string[]> => {
    const folders = new Set<string>();
    const globs = workspaceGlobs(patterns);
    const starts = walkStarts(globs);
    if (starts.size === 0) return [];
    const root = (await ports.fs.realpath?.(cwd)) ?? cwd;
    const listings = new Map<string, readonly string[]>();
    const walk = { cwd, root, patterns: globs, ports, folders, listings };
    for (const [prefix, depth] of starts) await ctx.use(walkWorkspace(walk, prefix, depth));
    return [...folders].toSorted();
  });

export const readWorkspacePackages = (
  cwd: string,
  patterns: readonly string[],
  ports: Ports,
): Op<readonly WorkspacePackage[]> =>
  op('readWorkspacePackages')(async (ctx): Promise<readonly WorkspacePackage[]> => {
    const folders = await ctx.use(workspaceFolders(cwd, patterns, ports));
    const result: WorkspacePackage[] = [];
    for (const folder of folders) {
      const manifestPath = join(directoryPath(cwd, folder), 'package.json');
      const read = await ctx.use(
        settle(op('readPackageManifest')(async () => await ports.fs.readText(manifestPath))),
      );
      if (read.kind === 'aborted') return panic(read.reason);
      const parsed = read.kind === 'ok' ? settleSync((): unknown => JSON.parse(read.value)) : read;
      const name =
        parsed.kind === 'ok' && isRecord(parsed.value) && typeof parsed.value['name'] === 'string'
          ? parsed.value['name']
          : undefined;
      result.push({ folder, name, isApp: isAppFolder(folder) });
    }
    return result;
  });

export { PNPM_WORKSPACE_FILE };
