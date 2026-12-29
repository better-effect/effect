import { childNodes, descendantsInOrder, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isLiteralShape } from '../../kit/wrappers.ts';
import type { WrapperLink } from '../../kit/wrappers.ts';
import { listOf } from '../../kit/node-guards.ts';

export const OP_PLACEHOLDER = '·';

export const TYPE_PREDICATE_NAME: RegExp = Object.freeze(/^is[A-Z]/);

export const TYPE_PREDICATE_SOURCES: readonly string[] = Object.freeze(['typescript']);

export const TEST_FRAMEWORK_SOURCES: readonly string[] = Object.freeze(['@rstest/core']);

export interface RawCallPolicy {
  readonly judged: boolean;
  readonly testFile: boolean;
  readonly pureMembers: readonly string[];
}

export interface Occurrence {
  readonly kind: 'policy' | 'raw';
  readonly text: string;
  readonly node: NodeRecord;
  readonly start: number;
}

function normalise(text: string): string {
  return text.replaceAll(/[\s_]+/g, '');
}

function isKeptAsWritten(node: NodeRecord): boolean {
  const value = node['value'];
  return node['type'] === 'Literal'
    ? typeof value !== 'number' && typeof value !== 'bigint'
    : node['type'] === 'TemplateLiteral' || node['type'] === 'Identifier';
}

function literalText(node: NodeRecord, source: string): string {
  const [start, end] = rangeOf(node);
  const kept = [node, ...descendantsInOrder(node)]
    .filter(isKeptAsWritten)
    .map(rangeOf)
    .toSorted(([left], [right]) => left - right);
  let text = '';
  let from = start;
  for (const [keptStart, keptEnd] of kept) {
    text += normalise(source.slice(from, keptStart)) + source.slice(keptStart, keptEnd);
    from = keptEnd;
  }
  return text + normalise(source.slice(from, end));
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
      parts.push(literalText(argument, source));
    }
    return `${link.name}(${parts.join(',')})`;
  };
  const text = render(0);
  return text === undefined || literals === 0 ? undefined : text;
}

function memberChain(
  callee: unknown,
): { readonly text: string; readonly root: string; readonly last: string } | undefined {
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
  return { text: [root, ...parts].join('.'), root, last: parts.at(-1) ?? '' };
}

function isLibrarySource(source: string): boolean {
  return !(
    source.startsWith('@better-effect/') ||
    source.startsWith('./') ||
    source.startsWith('../') ||
    source.startsWith('node:')
  );
}

function isPureMember(from: string, last: string, policy: RawCallPolicy): boolean {
  const typePredicate = TYPE_PREDICATE_SOURCES.includes(from) && TYPE_PREDICATE_NAME.test(last);
  return typePredicate || policy.pureMembers.includes(last);
}

function rawOccurrence(
  node: NodeRecord,
  imports: ReadonlyMap<string, string>,
  policy: RawCallPolicy,
): Occurrence | undefined {
  const callee = node['callee'];
  const member = memberChain(callee);
  const from = member === undefined ? undefined : imports.get(member.root);
  if (member === undefined || !isRecord(callee) || from === undefined || !isLibrarySource(from)) {
    return undefined;
  }
  if (isPureMember(from, member.last, policy)) return undefined;
  if (policy.testFile && TEST_FRAMEWORK_SOURCES.includes(from)) return undefined;
  return { kind: 'raw', text: member.text, node: callee, start: rangeOf(callee)[0] };
}

export function collectOccurrences(
  program: NodeRecord,
  source: string,
  chainOf: (call: NodeRecord) => readonly WrapperLink[],
  imports: ReadonlyMap<string, string>,
  policy: RawCallPolicy,
): readonly Occurrence[] {
  const found: Occurrence[] = [];
  const innerLinks = new Set<NodeRecord>();
  const occurrenceOf = (node: NodeRecord): Occurrence | undefined => {
    const chain = chainOf(node);
    for (const link of chain.slice(1)) innerLinks.add(link.call);
    if (chain.length > 0 && !innerLinks.has(node)) {
      const text = policyText(chain, source);
      return text === undefined
        ? undefined
        : { kind: 'policy', text, node, start: rangeOf(node)[0] };
    }
    return policy.judged && chain.length === 0 ? rawOccurrence(node, imports, policy) : undefined;
  };
  const visit = (node: NodeRecord): void => {
    if (node['type'] === 'CallExpression') {
      const occurrence = occurrenceOf(node);
      if (occurrence !== undefined) found.push(occurrence);
    }
    for (const child of childNodes(node)) visit(child);
  };
  visit(program);
  return found.toSorted((left, right) => left.start - right.start);
}
