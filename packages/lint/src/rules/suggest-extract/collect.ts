import { childNodes, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { isLiteralShape, wrapperChain } from '../../kit/wrappers.ts';
import type { WrapperLink } from '../../kit/wrappers.ts';
import { listOf } from '../../kit/node-guards.ts';

export const OP_PLACEHOLDER = '·';

export interface Occurrence {
  readonly kind: 'policy' | 'raw';
  readonly text: string;
  readonly node: NodeRecord;
  readonly start: number;
}

function normalise(text: string): string {
  return text.replace(/\s+/g, '').replace(/(?<=\d)_(?=\d)/g, '');
}

export function policyText(chain: readonly WrapperLink[], source: string): string | undefined {
  let literals = 0;
  const render = (index: number): string | undefined => {
    const link = chain[index];
    if (link === undefined) return OP_PLACEHOLDER;
    const args = link.call['arguments'];
    if (!Array.isArray(args)) return undefined;
    const parts: string[] = [];
    for (const [position, argument] of listOf(args).entries()) {
      if (position === link.opArgIndex) {
        const inner = render(index + 1);
        if (inner === undefined) return undefined;
        parts.push(inner);
        continue;
      }
      if (!isLiteralShape(argument) || !isRecord(argument)) return undefined;
      literals += 1;
      const [start, end] = rangeOf(argument);
      parts.push(normalise(source.slice(start, end)));
    }
    return `${link.name}(${parts.join(',')})`;
  };
  const text = render(0);
  return text === undefined || literals === 0 ? undefined : text;
}

function memberChain(
  callee: unknown,
): { readonly text: string; readonly root: string } | undefined {
  const parts: string[] = [];
  let current: unknown = callee;
  while (isRecord(current) && current['type'] === 'MemberExpression') {
    const property = current['property'];
    if (current['computed'] === true || !isRecord(property) || property['type'] !== 'Identifier') {
      return undefined;
    }
    parts.unshift(String(property['name']));
    current = current['object'];
  }
  if (!isRecord(current) || current['type'] !== 'Identifier' || parts.length === 0)
    return undefined;
  const root = String(current['name']);
  return { text: [root, ...parts].join('.'), root };
}

function isLibrarySource(source: string): boolean {
  return !(
    source.startsWith('@better-effect/') ||
    source.startsWith('./') ||
    source.startsWith('../') ||
    source.startsWith('node:')
  );
}

function rawOccurrence(
  node: NodeRecord,
  imports: ReadonlyMap<string, string>,
): Occurrence | undefined {
  const callee = node['callee'];
  const member = memberChain(callee);
  const from = member === undefined ? undefined : imports.get(member.root);
  if (member === undefined || !isRecord(callee) || from === undefined || !isLibrarySource(from)) {
    return undefined;
  }
  return { kind: 'raw', text: member.text, node: callee, start: rangeOf(callee)[0] };
}

export function collectOccurrences(
  program: NodeRecord,
  source: string,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
  imports: ReadonlyMap<string, string>,
  judgeRaw: boolean,
): readonly Occurrence[] {
  const found: Occurrence[] = [];
  const innerLinks = new Set<NodeRecord>();
  const occurrenceOf = (node: NodeRecord): Occurrence | undefined => {
    const chain = wrapperChain(node, names, namespaces);
    for (const link of chain.slice(1)) innerLinks.add(link.call);
    if (chain.length > 0 && !innerLinks.has(node)) {
      const text = policyText(chain, source);
      return text === undefined
        ? undefined
        : { kind: 'policy', text, node, start: rangeOf(node)[0] };
    }
    return judgeRaw && chain.length === 0 ? rawOccurrence(node, imports) : undefined;
  };
  const visit = (node: NodeRecord): void => {
    if (node['type'] === 'CallExpression') {
      const occurrence = occurrenceOf(node);
      if (occurrence !== undefined) found.push(occurrence);
    }
    for (const child of childNodes(node)) visit(child);
  };
  visit(program);
  return found.sort((left, right) => left.start - right.start);
}
