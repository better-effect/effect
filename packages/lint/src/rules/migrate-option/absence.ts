import type { Type, TypeChecker } from 'typescript';
import { asNode, identifierName, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { typeTestOf } from '../../kit/type-flags.ts';
import { isOptionConstituent, isStableSubject, variableAtName } from './representation.ts';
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

function initialValueOf(scan: Scan, node: NodeRecord): NodeRecord | undefined {
  if (!isStableSubject(scan, node)) return undefined;
  const [definition] = variableAtName(scan, node, identifierName(node) ?? '')?.defs ?? [];
  const declarator: unknown = definition?.node;
  if (!isRecord(declarator) || declarator['type'] !== 'VariableDeclarator') return undefined;
  return identifierName(declarator['id']) === undefined ? undefined : unwrapped(declarator['init']);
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

// For a subject with no representation, such as an inferred copy of a `None`.
// `never` names no absent value, so it proves nothing here.
export function isProvenAbsent(scan: Scan, subject: NodeRecord): boolean {
  const checker = scan.typed?.checker;
  const type = typeAtCall(scan, subject);
  if (checker === undefined || type === undefined) return false;
  return typeTestOf(checker, 'getNeverType')?.(type) !== true && isNarrowedToAbsent(scan, subject);
}

export function isKnownAbsent(scan: Scan, subject: NodeRecord): boolean {
  return startsAbsent(scan, subject) || isNarrowedToAbsent(scan, subject);
}
