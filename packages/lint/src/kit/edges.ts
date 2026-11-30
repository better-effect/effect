function notImplemented(...context: readonly unknown[]): never {
  throw new Error(`not implemented (${String(context.length)} arguments)`);
}

/** Directory names that mark an edge file. */
export const DEFAULT_EDGE_DIRS: readonly string[] = ['airlocks'];

/** Edge modules with a hard deadline (LB-11, Q-P3-17). */
export const DEFAULT_HARD_DEADLINE_EDGES: readonly string[] = [
  'airlocks/lambda',
  'airlocks/workers',
  'airlocks/main',
];

/** True when the project-relative path of `filename` contains the edge directory sequence. */
export function isEdgeFile(filename: string, cwd: string, dirs: readonly string[]): boolean {
  return notImplemented(filename, cwd, dirs);
}

/** True when the project-relative path of `filename` is one of `modules`, ignoring the extension. */
export function matchesModule(filename: string, cwd: string, modules: readonly string[]): boolean {
  return notImplemented(filename, cwd, modules);
}

/** True for a relative or alias import specifier that contains an edge directory segment. */
export function isEdgeImport(source: string, dirs: readonly string[]): boolean {
  return notImplemented(source, dirs);
}
