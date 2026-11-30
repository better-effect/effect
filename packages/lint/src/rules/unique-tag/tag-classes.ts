import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isBeCall } from '../../kit/be-imports.ts';
import type { BeName } from '../../kit/be-imports.ts';

/** A class whose `extends` clause is a core `Tagged('T')` call. */
export interface TagUse {
  readonly node: NodeRecord;
  /** The tag string, or undefined when it is not a literal. */
  readonly tag: string | undefined;
  /** The tag argument of `Tagged(...)`. */
  readonly tagNode: NodeRecord | undefined;
}

/**
 * The `Tagged('T')` call of a class heritage: either the heritage itself (`extends Tagged('T')<{...}>`)
 * or the callee of a call on it (`extends Tagged('T')<{...}>()`).
 */
function heritageCall(
  cls: NodeRecord,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): NodeRecord | undefined {
  const superClass = cls['superClass'];
  if (!isRecord(superClass) || superClass['type'] !== 'CallExpression') return undefined;
  if (isBeCall(superClass, names, namespaces, 'core', 'Tagged')) return superClass;
  const inner = superClass['callee'];
  return isRecord(inner) && isBeCall(inner, names, namespaces, 'core', 'Tagged')
    ? inner
    : undefined;
}

/** Classes of a program that extend core `Tagged(...)`, in source order. */
export function tagUses(
  program: Node,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): readonly TagUse[] {
  const found: TagUse[] = [];
  function visit(node: NodeRecord): void {
    if (node['type'] === 'ClassDeclaration' || node['type'] === 'ClassExpression') {
      const call = heritageCall(node, names, namespaces);
      if (call !== undefined) {
        const args = call['arguments'];
        const first: unknown = Array.isArray(args) ? (args as readonly unknown[])[0] : undefined;
        found.push({
          node,
          tag: stringTextOf(first),
          tagNode: isRecord(first) ? first : undefined,
        });
      }
    }
    for (const child of childNodes(node)) visit(child);
  }
  visit(asRecord(program));
  return found;
}
