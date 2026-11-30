import type { SourceCode } from '@oxlint/plugins';
import { childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { anchorStart } from '../../kit/comment-anchor.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';

/** Where a wiring is written: `name` is the new constant, `anchor` the start of the statement it goes in front of. */
export interface WiringPlan {
  readonly name: string;
  readonly anchor: number;
}

/** Name of the constant that holds the wiring of the factory map `map`. */
function wiringName(map: string): string {
  return `${map}Wiring`;
}

/** How many `run(op, <identifier>)` calls the program holds for each identifier; `run` is the name the file calls the runner. */
export function countRunMaps(program: NodeRecord, run = 'run'): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  const visit = (node: NodeRecord): void => {
    const callee = node['callee'];
    const second = (node['arguments'] as readonly NodeRecord[] | undefined)?.[1];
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

/** The statement of the module that holds `node`, or undefined when a function or class body is around it. */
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

/**
 * Plan for making the wiring of the factory map `map` in front of the module-level statement that holds `run`, so the
 * wrapper op does not build a handle on every run. Undefined when the run sits in a function, the map is not a module
 * constant declared before that statement, another run of the file hands the same map over (the name would be written
 * twice), or the name is taken.
 */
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
