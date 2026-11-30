import { projectRelativePath } from './generated.ts';

/** Directory names that mark an edge file. */
export const DEFAULT_EDGE_DIRS: readonly string[] = ['airlocks'];

/** Edge modules with a hard deadline (LB-11, Q-P3-17). */
export const DEFAULT_HARD_DEADLINE_EDGES: readonly string[] = [
  'airlocks/lambda',
  'airlocks/workers',
  'airlocks/main',
];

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

/** True when the project-relative path of `filename` contains the edge directory sequence. */
export function isEdgeFile(filename: string, cwd: string, dirs: readonly string[]): boolean {
  const directories = segmentsOf(projectRelativePath(filename, cwd)).slice(0, -1);
  return dirs.some((dir) => hasSequence(directories, segmentsOf(dir.replaceAll('\\', '/'))));
}

/** True when the project-relative path of `filename` is one of `modules`, ignoring the extension. */
export function matchesModule(filename: string, cwd: string, modules: readonly string[]): boolean {
  const path = segmentsOf(stripExtension(projectRelativePath(filename, cwd))).join('/');
  return modules.some(
    (module) => segmentsOf(stripExtension(module.replaceAll('\\', '/'))).join('/') === path,
  );
}

function isRelativeOrAlias(source: string): boolean {
  return /^(\.{1,2}(\/|$)|[@#~])/.test(source);
}

/** True for a relative or alias import specifier that contains an edge directory segment. */
export function isEdgeImport(source: string, dirs: readonly string[]): boolean {
  if (!isRelativeOrAlias(source)) return false;
  const segments = segmentsOf(source);
  return dirs.some((dir) => hasSequence(segments, segmentsOf(dir)));
}
