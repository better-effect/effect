import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { taggedHeritage } from '../../kit/failure-tag.ts';
import { listOf } from '../../kit/node-guards.ts';

export interface TagUse {
  readonly node: NodeRecord;
  readonly tag: string | undefined;
  readonly tagNode: NodeRecord | undefined;
}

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
        const first: unknown = listOf(args)[0];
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
