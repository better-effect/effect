import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { BeName } from '../../kit/be-imports.ts';
import { wrapperChain } from '../../kit/wrappers.ts';
import type { WrapperLink } from '../../kit/wrappers.ts';

/** Marker that stands for the wrapped op in a normalised combination. */
export const OP_PLACEHOLDER = '·';

/** One countable occurrence in a file. */
export interface Occurrence {
  readonly kind: 'policy' | 'raw';
  /** Normalised combination or callee text. */
  readonly text: string;
  /** Node the report is placed on. */
  readonly node: NodeRecord;
  readonly start: number;
}

function isLiteralShape(node: unknown): boolean {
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

/** Local import name to the module specifier it comes from. */
export function importSources(program: Node): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return found;
  for (const statement of body as readonly unknown[]) {
    if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') continue;
    const source = statement['source'];
    if (!isRecord(source) || typeof source['value'] !== 'string') continue;
    if (!Array.isArray(statement['specifiers'])) continue;
    for (const specifier of statement['specifiers'] as readonly unknown[]) {
      const local = isRecord(specifier) ? specifier['local'] : undefined;
      if (isRecord(local) && typeof local['name'] === 'string') {
        found.set(local['name'], source['value']);
      }
    }
  }
  return found;
}

function normalise(text: string): string {
  return text.replace(/\s+/g, '').replace(/(?<=\d)_(?=\d)/g, '');
}

/** Normalised text of a policy-like chain, or undefined when an option is not a literal or there is none. */
export function policyText(chain: readonly WrapperLink[], source: string): string | undefined {
  let literals = 0;
  const render = (index: number): string | undefined => {
    const link = chain[index];
    if (link === undefined) return OP_PLACEHOLDER;
    const args = link.call['arguments'];
    if (!Array.isArray(args)) return undefined;
    const parts: string[] = [];
    for (const [position, argument] of (args as readonly unknown[]).entries()) {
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

/** Dotted callee text of a member chain rooted at an identifier, with that root name. */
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

/** Policy-like chains and raw library calls of a program, in source order. */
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
  const visit = (node: NodeRecord): void => {
    if (node['type'] === 'CallExpression') {
      const chain = wrapperChain(node, names, namespaces);
      for (const link of chain.slice(1)) innerLinks.add(link.call);
      if (chain.length > 0 && !innerLinks.has(node)) {
        const text = policyText(chain, source);
        if (text !== undefined) {
          found.push({ kind: 'policy', text, node, start: rangeOf(node)[0] });
        }
      } else if (judgeRaw && chain.length === 0) {
        const callee = node['callee'];
        const member = memberChain(callee);
        const from = member === undefined ? undefined : imports.get(member.root);
        if (
          member !== undefined &&
          isRecord(callee) &&
          from !== undefined &&
          isLibrarySource(from)
        ) {
          found.push({ kind: 'raw', text: member.text, node: callee, start: rangeOf(callee)[0] });
        }
      }
    }
    for (const child of childNodes(node)) visit(child);
  };
  visit(program);
  return found.sort((left, right) => left.start - right.start);
}
