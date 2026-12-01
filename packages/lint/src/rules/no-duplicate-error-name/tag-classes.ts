import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { taggedHeritage } from '../../kit/failure-tag.ts';

/** A class whose `extends` clause is a core `NamedError('T')` call. */
export interface TagUse {
  readonly node: NodeRecord;
  /** The tag string, or undefined when it is not a literal. */
  readonly tag: string | undefined;
  /** The tag argument of `NamedError(...)`. */
  readonly tagNode: NodeRecord | undefined;
}

/** Classes of a program that extend core `NamedError(...)`, in source order. */
export function tagUses(
  program: Node,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): readonly TagUse[] {
  const found: TagUse[] = [];
  function visit(node: NodeRecord): void {
    if (node['type'] === 'ClassDeclaration' || node['type'] === 'ClassExpression') {
      const call = taggedHeritage(node, names, namespaces);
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
