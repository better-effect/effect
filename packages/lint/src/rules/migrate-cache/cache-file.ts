import type { Fixer, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, span } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

export type Bindings = ReadonlyMap<string, EffectBinding>;

const CALLABLE_RECEIVERS: ReadonlySet<string> = new Set([
  'Identifier',
  'MemberExpression',
  'CallExpression',
]);

export function propertyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  return typeof key['name'] === 'string' ? key['name'] : undefined;
}

export interface CacheFile {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;

  readonly hinted: ReadonlySet<string>;
}

export function textOf(file: CacheFile, node: NodeRecord): string {
  return file.sourceCode.getText(asNode(node));
}

export function replaceFix(
  node: NodeRecord,
  replacement: string,
): (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']> {
  return (fixer: Fixer) => fixer.replaceTextRange(span(node), replacement);
}

export function isFunctionExpression(node: NodeRecord): boolean {
  return node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression';
}

export type MakeMember = 'make' | 'makeWith';

export function receiverText(file: CacheFile, cache: NodeRecord): string {
  return CALLABLE_RECEIVERS.has(String(cache['type']))
    ? textOf(file, cache)
    : `(${textOf(file, cache)})`;
}
