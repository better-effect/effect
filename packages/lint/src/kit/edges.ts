import { posix } from 'node:path';
import { projectRelativePath } from './generated.ts';

export const DEFAULT_EDGE_DIRS: readonly string[] = Object.freeze(['airlocks']);

export const DEFAULT_HARD_DEADLINE_EDGES: readonly string[] = Object.freeze([
  'airlocks/lambda',
  'airlocks/workers',
  'airlocks/main',
]);

function segmentsOf(path: string): readonly string[] {
  return path.split('/').filter((segment) => segment !== '' && segment !== '.');
}

function hasSequence(segments: readonly string[], sequence: readonly string[]): boolean {
  if (sequence.length === 0 || sequence.length > segments.length) return false;
  for (let start = 0; start + sequence.length <= segments.length; start += 1) {
    if (sequence.every((segment, offset) => segments[start + offset] === segment)) return true;
  }
  return false;
}

function stripExtension(path: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return dot > slash + 1 ? path.slice(0, dot) : path;
}

export function isEdgeFile(filename: string, cwd: string, dirs: readonly string[]): boolean {
  const directories = segmentsOf(projectRelativePath(filename, cwd)).slice(0, -1);
  return dirs.some((dir) => hasSequence(directories, segmentsOf(dir.replaceAll('\\', '/'))));
}

export function matchesModule(filename: string, cwd: string, modules: readonly string[]): boolean {
  const path = segmentsOf(stripExtension(projectRelativePath(filename, cwd))).join('/');
  return modules.some(
    (module) => segmentsOf(stripExtension(module.replaceAll('\\', '/'))).join('/') === path,
  );
}

function isRelativeOrAlias(source: string): boolean {
  return /^(\.{1,2}(\/|$)|[@#~])/.test(source);
}

export function isEdgeImport(source: string, dirs: readonly string[]): boolean {
  if (!isRelativeOrAlias(source)) return false;
  const segments = segmentsOf(source);
  return dirs.some((dir) => hasSequence(segments, segmentsOf(dir)));
}

const DRIVE = Object.freeze(/^[a-z]:/i);

const ROOTED = Object.freeze(/^(?:[A-Z]:)?\//);

const RELATIVE_SPECIFIER = Object.freeze(/^\.{1,2}(?:\/|$)/);

export function resolvedPath(path: string): string {
  const slashed = path.replaceAll('\\', '/');
  const drive = DRIVE.exec(slashed)?.[0] ?? '';
  return `${drive.toUpperCase()}${posix.normalize(slashed.slice(drive.length))}`;
}

export function absolutePath(path: string, base: string): string {
  const resolved = resolvedPath(path);
  return ROOTED.test(resolved) ? resolved : resolvedPath(`${resolvedPath(base)}/${resolved}`);
}

function pathBelowRoot(filename: string, cwd: string): string | undefined {
  const file = resolvedPath(filename);
  if (!ROOTED.test(file)) return file === '..' || file.startsWith('../') ? undefined : file;
  const root = resolvedPath(cwd);
  const prefix = root.endsWith('/') ? root : `${root}/`;
  return file.startsWith(prefix) ? file.slice(prefix.length) : undefined;
}

function startsWithPattern(segments: readonly string[], pattern: readonly string[]): boolean {
  if (pattern.length === 0 || pattern.length > segments.length) return false;
  return pattern.every((segment, index) => segment === '*' || segment === segments[index]);
}

export function isUnderRootDir(filename: string, cwd: string, dirs: readonly string[]): boolean {
  const path = pathBelowRoot(filename, cwd);
  if (path === undefined) return false;
  const directories = segmentsOf(path).slice(0, -1);
  return dirs.some((dir) => startsWithPattern(directories, segmentsOf(dir.replaceAll('\\', '/'))));
}

export function isInFolder(file: string, folder: string): boolean {
  return startsWithPattern(segmentsOf(file).slice(0, -1), segmentsOf(folder));
}

export function importsModule(
  filename: string,
  cwd: string,
  specifier: string,
  modules: readonly string[],
): boolean {
  if (pathBelowRoot(filename, cwd) === undefined || !RELATIVE_SPECIFIER.test(specifier)) {
    return false;
  }
  const absolute = absolutePath(filename, cwd);
  const path = pathBelowRoot(resolvedPath(`${posix.dirname(absolute)}/${specifier}`), cwd);
  if (path === undefined) return false;
  return matchesModule(path, cwd, modules) || matchesModule(`${path}/index`, cwd, modules);
}
