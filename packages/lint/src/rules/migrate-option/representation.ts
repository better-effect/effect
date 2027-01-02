import type { Symbol as TsSymbol, Type, TypeChecker } from 'typescript';
import type { Context, SourceCode } from '@oxlint/plugins';
import type { Variable } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { getTypedServices } from '../../kit/typed.ts';
import type { TypedServices } from '../../kit/typed.ts';
import { isUnknownType, typeArgumentsOf, typeTestOf } from '../../kit/type-flags.ts';
import type { KnownTypeGetter } from '../../kit/type-flags.ts';
import { isOpenArgument } from './open-argument.ts';

export type Representation = 'plain' | 'union' | 'undecided';

export interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface Finding {
  readonly node: NodeRecord;
  readonly messageId: string;
  readonly edit?: Edit;
  readonly truthiness?: true;
}

export interface Scan {
  readonly text: string;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
  readonly typed: TypedServices | undefined;
  readonly sourceCode: SourceCode;
  readonly strict: boolean;
  readonly optionNames: ReadonlySet<string>;
}

type Decision = 'plain' | 'union' | 'undecided' | 'untyped';
const KEYWORD_ARGUMENTS: ReadonlySet<string> = new Set([
  'TSStringKeyword',
  'TSNumberKeyword',
  'TSBooleanKeyword',
  'TSBigIntKeyword',
  'TSSymbolKeyword',
  'TSObjectKeyword',
]);

const WHOLE_PARENTS: ReadonlySet<string> = new Set([
  'TSArrayType',
  'TSIntersectionType',
  'TSTypeOperator',
  'TSOptionalType',
]);

const OPERAND_SLOTS: ReadonlyMap<string, string> = new Map([
  ['MemberExpression', 'object'],
  ['CallExpression', 'callee'],
  ['ConditionalExpression', 'test'],
  ['TaggedTemplateExpression', 'tag'],
  ['ClassDeclaration', 'superClass'],
  ['ClassExpression', 'superClass'],
  ['Decorator', 'expression'],
  ['TSInstantiationExpression', 'expression'],
]);

const WRAPPING_PARENTS: ReadonlySet<string> = new Set([
  'UnaryExpression',
  'BinaryExpression',
  'LogicalExpression',
  'AwaitExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
]);

const ANNOTATION_HOSTS: ReadonlySet<string> = new Set([
  'VariableDeclarator',
  'AssignmentPattern',
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'TSDeclareFunction',
]);

const OPTION_CONSTITUENTS: ReadonlySet<string> = new Set(['Some', 'None']);
const KIND_TAGS: ReadonlySet<string> = new Set(['some', 'none']);

export function scanOf(context: Context, bindings: ReadonlyMap<string, EffectBinding>): Scan {
  const typed = getTypedServices(context);
  const options = typed?.program.getCompilerOptions();
  const strict = (options?.strictNullChecks ?? options?.strict) === true;
  return {
    text: context.sourceCode.text,
    bindings,
    typed,
    sourceCode: context.sourceCode,
    strict,
    optionNames: new Set(),
  };
}

export function textOf(scan: Scan, node: NodeRecord): string {
  const [start, end] = rangeOf(node);
  return scan.text.slice(start, end);
}

export function editOf(node: NodeRecord, text: string): Edit {
  const [start, end] = rangeOf(node);
  return { start, end, text };
}

function typeArgumentsOfNode(node: NodeRecord): readonly NodeRecord[] {
  const list = node['typeArguments'] ?? node['typeParameters'];
  return isRecord(list) ? nodesOf(list['params']) : [];
}

export function isOptionTypeReference(scan: Scan, node: NodeRecord): boolean {
  const name = node['typeName'];
  if (node['type'] !== 'TSTypeReference' || !isRecord(name)) return false;
  if (name['type'] !== 'TSQualifiedName') return false;
  const left = identifierName(name['left']);
  const binding = left === undefined ? undefined : scan.bindings.get(left);
  return binding?.module === 'Option' && identifierName(name['right']) === 'Option';
}

export function isNestedInOptionReference(scan: Scan, node: NodeRecord): boolean {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isOptionTypeReference(scan, current)) return true;
    current = parentOf(current);
  }
  return false;
}

function isKnownType(checker: TypeChecker, getter: KnownTypeGetter, type: Type): boolean {
  return typeTestOf(checker, getter)?.(type) === true;
}

export function isDeferred(type: Type): boolean {
  return type.isTypeParameter() || 'checkType' in type || 'objectType' in type;
}

function decideArgument(scan: Scan, argument: NodeRecord): Decision {
  const checker = checkerOf(scan);
  if (checker === undefined) {
    return KEYWORD_ARGUMENTS.has(String(argument['type'])) ? 'plain' : 'untyped';
  }
  const type = typeOfNode(scan, argument);
  if (type === undefined || isKnownType(checker, 'getNeverType', type)) return 'undecided';
  if (isEffectOption(checker, type)) return 'union';
  const undefinedType = checker.getUndefinedType();
  return excludesMember(checker, type, undefinedType, scan.strict) ? 'plain' : 'union';
}

function wrapsWhole(node: NodeRecord): boolean {
  const parent = parentOf(node);
  const type = String(parent?.['type']);
  return (
    WHOLE_PARENTS.has(type) || (type === 'TSIndexedAccessType' && parent?.['objectType'] === node)
  );
}

function argumentText(scan: Scan, argument: NodeRecord): string {
  const text = textOf(scan, argument);
  return isOpenArgument(argument) ? `(${text})` : text;
}

export function typeReferenceFinding(scan: Scan, node: NodeRecord): Finding {
  const [argument, ...rest] = typeArgumentsOfNode(node);
  if (argument === undefined || rest.length > 0) return { node, messageId: 'fallbackShape' };
  const decision = decideArgument(scan, argument);
  if (decision === 'untyped') return { node, messageId: 'needsTypes' };
  if (decision === 'undecided') return { node, messageId: 'fallbackRepresentation' };
  const text =
    decision === 'plain'
      ? `${argumentText(scan, argument)} | undefined`
      : `{ kind: 'some'; value: ${textOf(scan, argument)} } | { kind: 'none' }`;
  return {
    node,
    messageId: 'autoType',
    edit: editOf(node, wrapsWhole(node) ? `(${text})` : text),
  };
}

export function renderEdits(scan: Scan, node: NodeRecord, edits: readonly Edit[]): string {
  const [start, end] = rangeOf(node);
  let cursor = start;
  let output = '';
  for (const edit of edits.toSorted((left, right) => left.start - right.start)) {
    output += scan.text.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  return output + scan.text.slice(cursor, end);
}

export function checkerOf(scan: Scan): TypeChecker | undefined {
  return scan.typed?.checker;
}

export function typeOfNode(scan: Scan, node: NodeRecord): Type | undefined {
  const services = scan.typed;
  if (services === undefined) return undefined;
  const tsNode = services.toTsNode(asNode(node));
  const symbol =
    node['type'] === 'Identifier' ? services.checker.getSymbolAtLocation(tsNode) : undefined;
  return symbol === undefined
    ? services.checker.getTypeAtLocation(tsNode)
    : services.checker.getTypeOfSymbol(symbol);
}

function variableAt(scan: Scan, node: NodeRecord, name: string) {
  return visibleVariable(scopeAt(scan.sourceCode, node), name);
}

export function variableAtName(scan: Scan, node: NodeRecord, name: string): Variable | undefined {
  return variableAt(scan, node, name);
}

export function isStableSubject(scan: Scan, node: NodeRecord): boolean {
  const name = node['name'];
  if (node['type'] !== 'Identifier' || typeof name !== 'string') return false;
  const variable = variableAt(scan, node, name);
  return (
    variable?.references.every(
      (reference) =>
        !reference.isWrite() || reference.init || reference.identifier === asNode(node),
    ) ?? false
  );
}

export function needsParensAsOperand(node: NodeRecord): boolean {
  const type = node['type'];
  return (
    type === 'LogicalExpression' ||
    type === 'ConditionalExpression' ||
    type === 'AssignmentExpression' ||
    type === 'SequenceExpression' ||
    type === 'ArrowFunctionExpression'
  );
}

function wrapsInParent(node: NodeRecord, parent: NodeRecord): boolean {
  const type = String(parent['type']);
  const slot = OPERAND_SLOTS.get(type);
  return WRAPPING_PARENTS.has(type) || (slot !== undefined && parent[slot] === node);
}

export function placeOf(node: NodeRecord): {
  readonly position: NodeRecord;
  readonly parent: NodeRecord | undefined;
} {
  const outer = parentOf(node);
  const position = outer?.['type'] === 'ChainExpression' ? outer : node;
  return { position, parent: parentOf(position) };
}

export function wrapInContext(node: NodeRecord, text: string): string {
  const { position, parent } = placeOf(node);
  return parent !== undefined && wrapsInParent(position, parent) ? `(${text})` : text;
}

function annotatedOptionName(scan: Scan, node: NodeRecord): string | undefined {
  const annotation = node['typeAnnotation'];
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  const host = String(parentOf(node)?.['type']);
  const declared =
    isRecord(type) && isOptionTypeReference(scan, type) && ANNOTATION_HOSTS.has(host);
  return declared ? identifierName(node) : undefined;
}

export function optionNamesOf(scan: Scan, nodes: readonly NodeRecord[]): ReadonlySet<string> {
  return new Set(nodes.flatMap((node) => annotatedOptionName(scan, node) ?? []));
}

function declaredByEffect(checker: TypeChecker, symbol: TsSymbol): boolean {
  const [, file] = checker.getFullyQualifiedName(symbol).split('"');
  const source = file?.split('/node_modules/').at(-1);
  return source === 'effect' || source?.startsWith('effect/') === true;
}

export function isOptionConstituent(checker: TypeChecker, part: Type): boolean {
  const symbol = part.getSymbol();
  return (
    symbol !== undefined &&
    OPTION_CONSTITUENTS.has(symbol.getName()) &&
    declaredByEffect(checker, symbol)
  );
}

export function isEffectOption(checker: TypeChecker, type: Type): boolean {
  return (
    type.isUnion() &&
    type.types.length > 0 &&
    type.types.every((part) => isOptionConstituent(checker, part))
  );
}

export function hasKindTag(checker: TypeChecker, part: Type): boolean {
  const kind = part.getProperty('kind');
  if (kind === undefined) return false;
  const tag = checker.getTypeOfSymbol(kind);
  return tag.isStringLiteral() && KIND_TAGS.has(tag.value);
}

export function isKindUnion(checker: TypeChecker, type: Type): boolean {
  return (
    type.isUnion() && type.types.length > 0 && type.types.every((part) => hasKindTag(checker, part))
  );
}

export function isOptionLike(checker: TypeChecker, type: Type): boolean {
  return isEffectOption(checker, type) || isKindUnion(checker, type);
}

function optionArguments(checker: TypeChecker, type: Type): readonly Type[] {
  return type.isUnion() ? type.types.flatMap((part) => typeArgumentsOf(checker, part)) : [];
}

function isAnyOrVoid(checker: TypeChecker, type: Type): boolean {
  return (
    isKnownType(checker, 'getAnyType', type) ||
    type === checker.getVoidType() ||
    isUnknownType(checker, type)
  );
}

function constraintExcludes(
  checker: TypeChecker,
  type: Type,
  nullish: Type,
  strict: boolean,
): boolean {
  const constraint = checker.getBaseConstraintOfType(type);
  return (
    constraint !== undefined &&
    constraint !== type &&
    !isUnknownType(checker, constraint) &&
    excludesMember(checker, constraint, nullish, strict)
  );
}

export function excludesMember(
  checker: TypeChecker,
  type: Type,
  nullish: Type,
  strict: boolean,
): boolean {
  if (!strict) return true;
  if (isEffectOption(checker, type) || isAnyOrVoid(checker, type)) return false;
  if (type === nullish) return false;
  if (type.isUnion()) {
    return type.types.every((part) => excludesMember(checker, part, nullish, strict));
  }
  if (type.isIntersection()) {
    return type.types.some((part) => excludesMember(checker, part, nullish, strict));
  }
  return !isDeferred(type) || constraintExcludes(checker, type, nullish, strict);
}

export function representationOfValues(
  checker: TypeChecker,
  values: readonly Type[],
  strict: boolean,
): Representation {
  const present = values.filter((value) => !isKnownType(checker, 'getNeverType', value));
  if (present.length === 0) return 'undecided';
  const undefinedType = checker.getUndefinedType();
  return present.every((value) => excludesMember(checker, value, undefinedType, strict))
    ? 'plain'
    : 'union';
}

function unionWithUndefined(checker: TypeChecker, type: Type): boolean {
  return (
    type.isUnion() &&
    !isAnyOrVoid(checker, type) &&
    type.types.some((part) => part === checker.getUndefinedType())
  );
}

export function representationOf(
  checker: TypeChecker,
  type: Type,
  strict: boolean,
): Representation {
  if (isEffectOption(checker, type)) {
    return representationOfValues(checker, optionArguments(checker, type), strict);
  }
  if (isKindUnion(checker, type)) return 'union';
  return unionWithUndefined(checker, type) ? 'plain' : 'undecided';
}

export function optionValueCanBeNull(checker: TypeChecker, type: Type, strict: boolean): boolean {
  const nullType = checker.getNullType();
  return optionArguments(checker, type).some(
    (argument) => !excludesMember(checker, argument, nullType, strict),
  );
}
