import type { SourceCode } from '@oxlint/plugins';
import { childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { anchorStart } from '../../kit/comment-anchor.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';

export interface WiringPlan {
  readonly name: string;
  readonly anchor: number;
}

function wiringName(map: string): string {
  return `${map}Wiring`;
}

export function countRunMaps(program: NodeRecord, run = 'run'): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  const visit = (node: NodeRecord): void => {
    const callee = node['callee'];
    const second = nodesOf(node['arguments'])[1];
    if (
      node['type'] === 'CallExpression' &&
      isRecord(callee) &&
      callee['type'] === 'Identifier' &&
      callee['name'] === run &&
      second?.['type'] === 'Identifier'
    ) {
      const name = String(second['name']);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    for (const child of childNodes(node)) visit(child);
  };
  visit(program);
  return counts;
}

function moduleStatement(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord = node;
  for (;;) {
    const parent = parentOf(current);
    if (parent === undefined) return undefined;
    if (parent['type'] === 'Program') return current;
    if (isFunctionNode(parent) || parent['type'] === 'ClassBody') return undefined;
    current = parent;
  }
}

export function planWiring(
  sourceCode: SourceCode,
  run: NodeRecord,
  map: string,
  declarator: NodeRecord | undefined,
  uses: ReadonlyMap<string, number>,
): WiringPlan | undefined {
  const host = moduleStatement(run);
  if (
    host === undefined ||
    declarator === undefined ||
    moduleStatement(declarator) === undefined ||
    uses.get(map) !== 1
  )
    return undefined;
  if (rangeOf(declarator)[1] > rangeOf(host)[0]) return undefined;
  const name = wiringName(map);
  if (new RegExp(`\\b${name}\\b`).test(sourceCode.text)) return undefined;
  return { name, anchor: anchorStart(sourceCode, host) };
}
