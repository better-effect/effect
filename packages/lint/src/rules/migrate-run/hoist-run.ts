import type { SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { hoistableStatement } from '../../kit/hoist.ts';
import { kindCheckThrow } from '../../kit/outcome-text.ts';

/** Parents through which a call can be moved before its statement without reordering other evaluation. */
const ORDER_SAFE_PARENTS: ReadonlySet<string> = new Set([
  'ExpressionStatement',
  'ReturnStatement',
  'VariableDeclaration',
  'VariableDeclarator',
  'AwaitExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
]);

/** Base of the generated outcome name. */
export const OUTCOME_NAME = 'r';

/** Where and how a run call is hoisted. */
export interface HoistPlan {
  /** Statement the declaration and kind check go before. */
  readonly statement: NodeRecord;
  /** The expression (the call, or `await <call>`) replaced by the narrowed value. */
  readonly valueNode: NodeRecord;
  /** True when the statement consists only of `valueNode`, so the whole statement is replaced. */
  readonly standalone: boolean;
}

/** Inline callback text that rethrows a non-ok outcome and returns the value. */
export function inlineThen(name: string): string {
  return `(${name}) => { ${kindCheckThrow(name)} return ${name}.value; }`;
}

/** Plan for hoisting the run `call` (whose awaited form is `valueNode`), or undefined when it cannot move. */
export function planHoist(call: NodeRecord, valueNode: NodeRecord): HoistPlan | undefined {
  let current: NodeRecord = valueNode;
  let parent = parentOf(current);
  while (parent !== undefined && ORDER_SAFE_PARENTS.has(String(parent['type']))) {
    if (parent['type'] === 'VariableDeclarator' && parent['init'] !== current) return undefined;
    if (String(parent['type']).endsWith('Statement') || parent['type'] === 'VariableDeclaration') {
      const target = hoistableStatement(asNode(call));
      if (target === undefined) return undefined;
      const statement = asRecord(target.statement);
      if (statement !== parent) return undefined;
      const standalone =
        statement['type'] === 'ExpressionStatement' && statement['expression'] === valueNode;
      return { statement, valueNode, standalone };
    }
    current = parent;
    parent = parentOf(current);
  }
  return undefined;
}

/** Leading whitespace of the line a node starts on. */
export function indentOf(sourceCode: SourceCode, node: NodeRecord): string {
  const [start] = rangeOf(node);
  const text = sourceCode.text;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const match = /^[ \t]*/.exec(text.slice(lineStart, start));
  return match?.[0] ?? '';
}

/** Text of the hoisted declaration and check lines, each ending in `;`, joined with the indent. */
export function hoistedLines(name: string, runText: string, indent: string): string {
  return `const ${name} = await ${runText};\n${indent}${kindCheckThrow(name)}`;
}
