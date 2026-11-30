import { isRecord, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { beCallee } from './better-effect-imports.ts';
import type { BeName } from './better-effect-imports.ts';

/** Wrapper export names by package. */
export const DEFAULT_WRAPPERS: Readonly<Record<string, readonly string[]>> = {
  core: ['timeout', 'shield', 'provide', 'recover', 'map', 'mapError', 'tap', 'orElse'],
  schedule: ['retry', 'repeat'],
  cache: ['memo'],
  otel: ['traced'],
};

/** One wrapper call in a chain. */
export interface WrapperLink {
  readonly name: string;
  readonly call: NodeRecord;
  /** Index of the argument that holds the wrapped op. */
  readonly opArgIndex: number;
}

/** Wrapper exports whose wrapped op is the second argument (`traced(name, op)`). */
const NAME_FIRST_WRAPPERS: ReadonlySet<string> = new Set(['otel:traced']);

/** Wrapper calls from `call` inward, outermost first, following the wrapped-op argument (index 0; 1 for `traced(name, op)`). */
export function wrapperChain(
  call: NodeRecord,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): readonly WrapperLink[] {
  const chain: WrapperLink[] = [];
  let current: unknown = call;
  while (isRecord(current) && current['type'] === 'CallExpression') {
    const callee = beCallee(current['callee'], names, namespaces);
    if (callee === undefined || !(DEFAULT_WRAPPERS[callee.pkg] ?? []).includes(callee.name)) break;
    const opArgIndex = NAME_FIRST_WRAPPERS.has(`${callee.pkg}:${callee.name}`) ? 1 : 0;
    chain.push({ name: callee.name, call: current, opArgIndex });
    const args = current['arguments'];
    current = Array.isArray(args) ? (args as readonly unknown[])[opArgIndex] : undefined;
  }
  return chain;
}

/** True for a literal-only expression: literals, plain templates, unary of those, arrays and plain-key objects of those. */
export function isLiteralShape(node: unknown): boolean {
  if (!isRecord(node)) return false;
  switch (node['type']) {
    case 'Literal':
      return true;
    case 'TemplateLiteral':
      return Array.isArray(node['expressions']) && node['expressions'].length === 0;
    case 'UnaryExpression':
      return isLiteralShape(node['argument']);
    case 'ArrayExpression':
      return (
        Array.isArray(node['elements']) &&
        (node['elements'] as readonly unknown[]).every(isLiteralShape)
      );
    case 'ObjectExpression':
      return (
        Array.isArray(node['properties']) &&
        (node['properties'] as readonly unknown[]).every(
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

/** Key of a chain: wrapper names and literal option texts (`?` for non-literal ones), the wrapped op as `·`. */
export function chainKey(
  chain: readonly WrapperLink[],
  sourceCode: { readonly text: string },
): string {
  const links = chain.map((link) => {
    const args = link.call['arguments'];
    const others = (Array.isArray(args) ? (args as readonly unknown[]) : [])
      .filter((_, index) => index !== link.opArgIndex)
      .map((argument) => optionText(argument, sourceCode.text));
    return `${link.name}(${others.join(', ')})`;
  });
  return [...links, '·'].join('>');
}
