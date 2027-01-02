import { posix } from 'node:path';
import { isRecord } from './ast.ts';
import { absolutePath, isInFolder } from './edges.ts';

export const BORDER_FOLDER = 'airlocks';

export const SOURCE_FOLDER = 'src';

export const PROJECT_CONFIG = 'tsconfig.json';

export const PACKAGE_MANIFEST = 'package.json';

export const AIRLOCK_DIRS_DESCRIPTION =
  'folders that are a border besides airlocks/ under the source root, relative to the lint working folder';

export const BORDER_DOOR_OPTIONS_SCHEMA = Object.freeze({
  type: 'object',
  properties: Object.freeze({
    airlockDirs: Object.freeze({
      type: 'array',
      items: Object.freeze({ type: 'string', minLength: 1 } as const),
      description: AIRLOCK_DIRS_DESCRIPTION,
    } as const),
    airlockModules: Object.freeze({
      type: 'array',
      items: Object.freeze({ type: 'string', minLength: 1 } as const),
    } as const),
  }),
  additionalProperties: false,
} as const);

const WILDCARD = Object.freeze(/[*?[{]/);

export interface Border {
  readonly borders: readonly string[];
  readonly unreadable?: { readonly config: string; readonly reason: string };
}

export function foldersAbove(path: string): readonly string[] {
  const parent = posix.dirname(path);
  return parent === path || parent === '.' ? [] : [parent, ...foldersAbove(parent)];
}

export function withoutJsoncExtras(text: string): string {
  const tokens =
    /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*(?:[^*]|\*(?!\/))*\*\/|,(?=(?:\s|\/\/[^\n]*(?![^\n])|\/\*(?:[^*]|\*(?!\/))*\*\/)*[\]}])/g;
  return text.trimStart().replaceAll(tokens, (_token, kept: string | undefined) => kept ?? ' ');
}

function staticPrefix(pattern: string): string {
  const parts = pattern.replaceAll('\\', '/').split('/');
  const wildcard = parts.findIndex((part) => WILDCARD.test(part));
  if (wildcard !== -1) return parts.slice(0, wildcard).join('/');
  const namesFile = posix.extname(parts.at(-1) ?? '') !== '';
  return parts.slice(0, namesFile ? -1 : parts.length).join('/');
}

function commonFolder(folders: readonly string[]): string {
  const [first = [], ...others] = folders.map((folder) => folder.split('/'));
  const differs = first.findIndex((part, index) => others.some((other) => other[index] !== part));
  const common = first.slice(0, differs === -1 ? first.length : differs).join('/');
  return common === '' ? '/' : common;
}

function includeRoot(project: string, settings: unknown): string | undefined {
  const include = isRecord(settings) ? settings['include'] : undefined;
  if (!Array.isArray(include)) return undefined;
  const roots = include
    .filter((entry: unknown) => typeof entry === 'string')
    .map((entry) => absolutePath(staticPrefix(entry), project));
  return roots.length === 0 ? undefined : commonFolder(roots);
}

export function borderReport(
  border: Border,
  outsideId: string,
): { readonly messageId: string; readonly data: Record<string, string> } {
  return border.unreadable === undefined
    ? { messageId: outsideId, data: { borders: [...new Set(border.borders)].join(', ') } }
    : { messageId: 'borderConfigUnreadable', data: { ...border.unreadable } };
}

export function isInBorder(filename: string, cwd: string, border: Border): boolean {
  const file = absolutePath(filename, cwd);
  return border.borders.some((folder) => isInFolder(file, absolutePath(folder, cwd)));
}

export function configuredRoot(project: string, settings: unknown): string | undefined {
  const compiler = isRecord(settings) ? settings['compilerOptions'] : undefined;
  const rootDir = isRecord(compiler) ? compiler['rootDir'] : undefined;
  if (typeof rootDir === 'string') return absolutePath(rootDir, project);
  return includeRoot(project, settings);
}

export type Unreadable = NonNullable<Border['unreadable']>;
