import type { Node } from '@oxlint/plugins';
import type { NodeRecord } from './ast.ts';
import type { BeName } from './be-imports.ts';

/** Property keys that carry a failure's tag. One switch point for the core rename `_tag` to `name` (DL-58, LB-03). */
export const FAILURE_TAG_KEYS: readonly string[] = ['_tag'];

/** A class that extends core `Tagged('T')`. */
export interface TaggedClass {
  readonly className: string;
  /** The tag string, or undefined when it is not a string literal. */
  readonly tag: string | undefined;
  readonly node: NodeRecord;
  readonly tagNode: NodeRecord | undefined;
}

function notImplemented(...context: readonly unknown[]): never {
  throw new Error(`not implemented (${String(context.length)} arguments)`);
}

/** Class declarations and class expressions bound to a const that extend core `Tagged('T')`. */
export function taggedClasses(
  program: Node,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): readonly TaggedClass[] {
  return notImplemented(program, names, namespaces);
}

/** True for a member expression that reads a tag key (`e._tag`, `e['_tag']`). */
export function isTagRead(member: NodeRecord): boolean {
  return notImplemented(member);
}
