import type { NodeRecord } from '../../kit/ast.ts';
import {
  asNode,
  childNodes,
  identifierName,
  isMemberPropertyName,
  isPlainPropertyKey,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { withOpName } from '../../kit/op-naming.ts';
import type { SourceCode } from '@oxlint/plugins';

/**
 * Renders `op<{ errors; deps }>('name')(async ({ ... }) => { body })` with the given context members. The
 * caller passes the SP-15 name of the op (`opNameAt`); without one the body stays an anonymous arrow.
 */
export function opBlock(
  sourceCode: SourceCode,
  errors: readonly string[],
  deps: readonly string[],
  context: readonly string[],
  body: readonly string[],
  name?: string,
): string {
  const members: string[] = [];
  const errorList = [...new Set(errors)];
  const depList = [...new Set(deps)];
  if (errorList.length > 0) members.push(`errors: ${errorList.join(' | ')}`);
  if (depList.length > 0) members.push(`deps: ${depList.join(' & ')}`);
  const spec = members.length === 0 ? '' : `<{ ${members.join('; ')} }>`;
  const ctx = context.length === 0 ? '()' : `({ ${context.join(', ')} })`;
  const text = `${emittedName(sourceCode, 'op')}${spec}()(async ${ctx} => {\n${body.map((line) => `  ${line}`).join('\n')}\n})`;
  return name === undefined ? text : withOpName(text, name);
}

/** True when `node` is an identifier named `param` that reads the parameter (not a property name or object key). */
function isRenamedReference(node: NodeRecord, param: string): boolean {
  if (identifierName(node) !== param) return false;
  const parent = parentOf(node);
  const isKey = isPlainPropertyKey(node, parent) && parent?.['shorthand'] !== true;
  return !isMemberPropertyName(node, parent) && !isKey;
}

/** Source text of `body` with every reference to parameter `param` renamed to `to`. */
export function renamed(
  sourceCode: SourceCode,
  body: NodeRecord,
  param: string,
  to: string,
): string {
  const [start, end] = rangeOf(body);
  const hits: (readonly [number, number])[] = [];
  const walk = (node: NodeRecord): void => {
    if (isRenamedReference(node, param)) hits.push(rangeOf(node));
    for (const child of childNodes(node)) walk(child);
  };
  walk(body);
  let out = '';
  let position = start;
  for (const [from, upTo] of hits.sort((leftHit, rightHit) => leftHit[0] - rightHit[0])) {
    out += sourceCode.text.slice(position, from) + to;
    position = upTo;
  }
  return out + sourceCode.text.slice(position, end);
}

/** Text of a node. */
export function textOf(sourceCode: SourceCode, node: NodeRecord): string {
  return sourceCode.getText(asNode(node));
}
