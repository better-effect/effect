import { isAbsolute, posix } from 'node:path';
import { hasEntry, parseJsonText, readProjectFile } from '../airlocks/project-files.ts';
import { isRecord } from './ast.ts';
import { absolutePath, isInFolder, resolvedPath } from './edges.ts';

export const BORDER_FOLDER = 'airlocks';

export const SOURCE_FOLDER = 'src';

export const PROJECT_CONFIG = 'tsconfig.json';

export const PACKAGE_MANIFEST = 'package.json';

export const AIRLOCK_DIRS_DESCRIPTION =
  'folders that are a border besides airlocks/ under the source root, relative to the lint working folder';

const WILDCARD = Object.freeze(/[*?[{]/);

export interface Border {
  readonly borders: readonly string[];
  readonly unreadable?: { readonly config: string; readonly reason: string };
}

function exists(path: string): boolean {
  if (!isAbsolute(path)) return false;
  const found = hasEntry(path);
  return found.kind === 'ok' && found.value;
}

function foldersAbove(path: string): readonly string[] {
  const parent = posix.dirname(path);
  return parent === path || parent === '.' ? [] : [parent, ...foldersAbove(parent)];
}

function folderWith(folders: readonly string[], name: string): string | undefined {
  return folders.find((folder) => exists(posix.join(folder, name)));
}

function withoutJsoncExtras(text: string): string {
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

function sourceRoot(project: string, settings: unknown): string {
  const compiler = isRecord(settings) ? settings['compilerOptions'] : undefined;
  const rootDir = isRecord(compiler) ? compiler['rootDir'] : undefined;
  if (typeof rootDir === 'string') return absolutePath(rootDir, project);
  const included = includeRoot(project, settings);
  if (included !== undefined) return included;
  const source = posix.join(project, SOURCE_FOLDER);
  return exists(source) ? source : project;
}

type Unreadable = NonNullable<Border['unreadable']>;

type Settings = { readonly value: unknown } | { readonly unreadable: Unreadable };

function readSettings(config: string, root: string): Settings {
  const read = readProjectFile(config);
  const parsed =
    read.kind === 'ok' ? parseJsonText(withoutJsoncExtras(read.value ?? ''), config) : read;
  if (parsed.kind === 'ok') return { value: parsed.value };
  const reason = parsed.kind === 'failure' ? parsed.error.message : String(parsed.defect);
  return { unreadable: { config: posix.relative(root, config), reason } };
}

export function findBorder(filename: string, cwd: string, airlockDirs: readonly string[]): Border {
  const root = resolvedPath(cwd);
  const folders = foldersAbove(absolutePath(filename, cwd));
  const configured = folderWith(folders, PROJECT_CONFIG);
  const project = configured ?? folderWith(folders, PACKAGE_MANIFEST) ?? root;
  const settings =
    configured === undefined
      ? { value: undefined }
      : readSettings(posix.join(configured, PROJECT_CONFIG), root);
  if ('unreadable' in settings) {
    return { borders: [...airlockDirs], unreadable: settings.unreadable };
  }
  const detected = posix.join(sourceRoot(project, settings.value), BORDER_FOLDER);
  return { borders: [posix.relative(root, detected), ...airlockDirs] };
}

export function borderReport(
  border: Border,
  outsideId: string,
): { readonly messageId: string; readonly data: Record<string, string> } {
  return border.unreadable === undefined
    ? { messageId: outsideId, data: { borders: border.borders.join(', ') } }
    : { messageId: 'borderConfigUnreadable', data: { ...border.unreadable } };
}

export function isInBorder(filename: string, cwd: string, border: Border): boolean {
  const file = absolutePath(filename, cwd);
  return border.borders.some((folder) => isInFolder(file, absolutePath(folder, cwd)));
}
