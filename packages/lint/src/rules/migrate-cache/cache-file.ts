import type { Fixer, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

/** The `effect` bindings of a file, by local name. */
export type Bindings = ReadonlyMap<string, EffectBinding>;

const CALLABLE_RECEIVERS: ReadonlySet<string> = new Set([
  'Identifier',
  'MemberExpression',
  'CallExpression',
]);

/** Plain key name of a non-computed property; undefined for any other node. */
export function propertyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  return typeof key['name'] === 'string' ? key['name'] : undefined;
}

/** Per-file data the cache helpers read. */
export interface CacheFile {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  /** Names the option `memoExports` lists. */
  readonly hinted: ReadonlySet<string>;
}

/** Source text of a node of the file. */
export function textOf(file: CacheFile, node: NodeRecord): string {
  return file.sourceCode.getText(asNode(node));
}

/** Fix that writes `replacement` over `node`. */
export function replaceFix(
  node: NodeRecord,
  replacement: string,
): (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']> {
  return (fixer: Fixer) =>
    fixer.replaceTextRange([...rangeOf(node)] as [number, number], replacement);
}

/** True for an arrow or function expression. */
export function isFunctionExpression(node: NodeRecord): boolean {
  return node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression';
}

/** The `Cache` constructors the rule turns into `memo`. */
export type MakeMember = 'make' | 'makeWith';

/** Receiver text of a call or member access on the cache expression. */
export function receiverText(file: CacheFile, cache: NodeRecord): string {
  return CALLABLE_RECEIVERS.has(String(cache['type']))
    ? textOf(file, cache)
    : `(${textOf(file, cache)})`;
}
