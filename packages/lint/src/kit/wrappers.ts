import { isArray } from '@better-effect/kernel/guards';
import type { Context } from '@oxlint/plugins';
import { isRecord, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { beCallee, visibleBeCallee } from './better-effect-imports.ts';
import type { BeName } from './better-effect-imports.ts';

export const DEFAULT_WRAPPERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  core: Object.freeze([
    'timeout',
    'shield',
    'provide',
    'recover',
    'map',
    'mapError',
    'tap',
    'orElse',
  ]),
  schedule: Object.freeze(['retry', 'repeat']),
  cache: Object.freeze(['memo']),
  opentelemetry: Object.freeze(['withSpan']),
});

export interface WrapperLink {
  readonly name: string;
  readonly call: NodeRecord;
  readonly opArgIndex: number;
}

const NAME_FIRST_WRAPPERS: ReadonlySet<string> = new Set(['opentelemetry:withSpan']);

export function wrapperChain(
  call: NodeRecord,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
  context?: Context,
): readonly WrapperLink[] {
  const chain: WrapperLink[] = [];
  const calleeOf = (callee: unknown): BeName | undefined =>
    context === undefined
      ? beCallee(callee, names, namespaces)
      : visibleBeCallee(context, callee, names, namespaces);
  let current: unknown = call;
  while (isRecord(current) && current['type'] === 'CallExpression') {
    const callee = calleeOf(current['callee']);
    if (callee === undefined || !(DEFAULT_WRAPPERS[callee.pkg] ?? []).includes(callee.name)) break;
    const opArgIndex = NAME_FIRST_WRAPPERS.has(`${callee.pkg}:${callee.name}`) ? 1 : 0;
    chain.push({ name: callee.name, call: current, opArgIndex });
    const args = current['arguments'];
    current = isArray(args) ? args[opArgIndex] : undefined;
  }
  return chain;
}

export function isLiteralShape(node: unknown): boolean {
  if (!isRecord(node)) return false;
  switch (node['type']) {
    case 'Literal':
      return true;
    case 'TemplateLiteral':
      return isArray(node['expressions']) && node['expressions'].length === 0;
    case 'UnaryExpression':
      return isLiteralShape(node['argument']);
    case 'ArrayExpression':
      return isArray(node['elements']) && node['elements'].every(isLiteralShape);
    case 'ObjectExpression':
      return (
        isArray(node['properties']) &&
        node['properties'].every(
          (property) =>
            isRecord(property) &&
            property['type'] === 'Property' &&
            property['computed'] !== true &&
            property['shorthand'] !== true &&
            property['kind'] === 'init' &&
            isLiteralShape(property['value']),
        )
      );
    default:
      return false;
  }
}

function optionText(node: unknown, text: string): string {
  if (!isRecord(node) || !isLiteralShape(node)) return '?';
  const [start, end] = rangeOf(node);
  return text.slice(start, end);
}

export function chainKey(
  chain: readonly WrapperLink[],
  sourceCode: { readonly text: string },
): string {
  const links = chain.map((link) => {
    const args = link.call['arguments'];
    const others = (isArray(args) ? args : [])
      .filter((_, index) => index !== link.opArgIndex)
      .map((argument) => optionText(argument, sourceCode.text));
    return `${link.name}(${others.join(', ')})`;
  });
  return [...links, '·'].join('>');
}
