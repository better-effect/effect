import type { Type, TypeChecker } from 'typescript';
import { asNode, identifierName, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { typeTestOf } from '../../kit/type-flags.ts';
import {
  isEffectOption,
  isOptionConstituent,
  isStableSubject,
  representationOf,
  typeOfNode,
  variableAtName,
} from './representation.ts';
import type { Scan } from './representation.ts';

const TRANSPARENT_WRAPPERS: ReadonlySet<string> = new Set([
  'TSNonNullExpression',
  'TSSatisfiesExpression',
]);

function unwrapped(node: unknown): NodeRecord | undefined {
  let current = node;
  while (isRecord(current) && TRANSPARENT_WRAPPERS.has(String(current['type']))) {
    current = current['expression'];
  }
  return isRecord(current) ? current : undefined;
}

function declaratorOf(scan: Scan, node: NodeRecord): NodeRecord | undefined {
  if (!isStableSubject(scan, node)) return undefined;
  const [definition] = variableAtName(scan, node, identifierName(node) ?? '')?.defs ?? [];
  const declarator: unknown = definition?.node;
  if (!isRecord(declarator) || declarator['type'] !== 'VariableDeclarator') return undefined;
  return identifierName(declarator['id']) === undefined ? undefined : declarator;
}

function initialValueOf(scan: Scan, node: NodeRecord): NodeRecord | undefined {
  return unwrapped(declaratorOf(scan, node)?.['init']);
}

function copiedValueOf(scan: Scan, node: NodeRecord): NodeRecord | undefined {
  const declarator = declaratorOf(scan, node);
  const id = declarator?.['id'];
  if (!isRecord(id) || isRecord(id['typeAnnotation'])) return undefined;
  return unwrapped(declarator?.['init']);
}

function isNoneCall(scan: Scan, node: NodeRecord): boolean {
  const callee = node['callee'];
  if (node['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  const used = resolveEffectMember(asNode(callee), scan.bindings);
  return used?.module === 'Option' && used.member === 'none';
}

function startsAbsent(scan: Scan, subject: NodeRecord): boolean {
  const seen = new Set<NodeRecord>();
  let value = initialValueOf(scan, subject);
  while (value !== undefined && !seen.has(value)) {
    if (isNoneCall(scan, value)) return true;
    seen.add(value);
    value = initialValueOf(scan, value);
  }
  return false;
}

function isNoneKind(checker: TypeChecker, part: Type): boolean {
  const kind = part.getProperty('kind');
  if (kind === undefined) return false;
  const tag = checker.getTypeOfSymbol(kind);
  return tag.isStringLiteral() && tag.value === 'none';
}

function isAbsentPart(checker: TypeChecker, part: Type): boolean {
  if (part === checker.getUndefinedType()) return true;
  if (typeTestOf(checker, 'getNeverType')?.(part) === true) return true;
  return isOptionConstituent(checker, part)
    ? part.getSymbol()?.getName() === 'None'
    : isNoneKind(checker, part);
}

function typeAtCall(scan: Scan, subject: NodeRecord): Type | undefined {
  const services = scan.typed;
  return services?.checker.getTypeAtLocation(services.toTsNode(asNode(subject)));
}

function isNarrowedToAbsent(scan: Scan, subject: NodeRecord): boolean {
  const checker = scan.typed?.checker;
  const type = typeAtCall(scan, subject);
  if (checker === undefined || type === undefined) return false;
  const parts = type.isUnion() ? type.types : [type];
  return parts.every((part) => isAbsentPart(checker, part));
}

function isProvenPresent(scan: Scan, subject: NodeRecord): boolean {
  const checker = scan.typed?.checker;
  const type = typeAtCall(scan, subject);
  if (checker === undefined || type === undefined) return false;
  return isOptionConstituent(checker, type) && type.getSymbol()?.getName() === 'Some';
}

function declaredRepresentation(scan: Scan, node: NodeRecord): 'plain' | 'union' | undefined {
  const checker = scan.typed?.checker;
  const type = typeOfNode(scan, node);
  if (checker === undefined || type === undefined || !isEffectOption(checker, type)) {
    return undefined;
  }
  const decided = representationOf(checker, type, scan.strict);
  return decided === 'undecided' ? undefined : decided;
}

export function copiedRepresentation(
  scan: Scan,
  subject: NodeRecord,
): 'plain' | 'union' | undefined {
  if (!isProvenPresent(scan, subject)) return undefined;
  const seen = new Set<NodeRecord>();
  let value = copiedValueOf(scan, subject);
  while (value?.['type'] === 'Identifier' && !seen.has(value)) {
    const decided = declaredRepresentation(scan, value);
    if (decided !== undefined) return decided;
    seen.add(value);
    value = copiedValueOf(scan, value);
  }
  return undefined;
}

export function isProvenAbsent(scan: Scan, subject: NodeRecord): boolean {
  const checker = scan.typed?.checker;
  const type = typeAtCall(scan, subject);
  if (checker === undefined || type === undefined) return false;
  return typeTestOf(checker, 'getNeverType')?.(type) !== true && isNarrowedToAbsent(scan, subject);
}

export function isKnownAbsent(scan: Scan, subject: NodeRecord): boolean {
  return startsAbsent(scan, subject) || isNarrowedToAbsent(scan, subject);
}
