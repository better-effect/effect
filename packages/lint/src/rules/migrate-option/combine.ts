import type { Type, TypeChecker } from 'typescript';
import { identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { typeArgumentsOf } from '../../kit/type-flags.ts';
import { representationOfExpected } from './bridges.ts';
import { clearFormOf, isReadAsDeclared } from './combine-declared.ts';
import { fitsJoins } from './combine-joins.ts';
import { isReadAsOption, placeOf } from './combine-place.ts';
import type { Place } from './combine-place.ts';
import {
  checkerOf,
  editOf,
  excludesMember,
  hasKindTag,
  isEffectOption,
  isOptionConstituent,
  isStableSubject,
  optionValueCanBeNull,
  representationOfValues,
  typeOfNode,
  variableAtName,
  wrapInContext,
} from './representation.ts';
import type { Finding, Representation, Scan } from './representation.ts';
import { argumentsOf, commentOutside, representationOfOperand, unionText } from './rewrites.ts';

export type CombineMember = 'all' | 'product' | 'zipWith' | 'firstSomeOf';

interface Parts {
  readonly operands: readonly NodeRecord[];
  readonly combiner: NodeRecord | undefined;
}

interface Operand {
  readonly name: string;
  readonly decided: Representation;
  readonly nullable: boolean;
  readonly taggedValues: readonly Type[];
}

const ARITY: Readonly<Record<CombineMember, number>> = Object.freeze({
  all: 1,
  firstSomeOf: 1,
  product: 2,
  zipWith: 3,
});

const LISTS: ReadonlySet<string> = new Set(['all', 'product']);

export function isCombineMember(member: string): member is CombineMember {
  return Object.hasOwn(ARITY, member);
}

function listElements(list: NodeRecord): readonly NodeRecord[] {
  const written = list['type'] === 'ArrayExpression' ? list['elements'] : undefined;
  const elements = nodesOf(written);
  return Array.isArray(written) && written.length === elements.length ? elements : [];
}

function partsOf(call: NodeRecord, member: CombineMember): Parts | undefined {
  const args = argumentsOf(call);
  const [first, , combiner] = args;
  if (first === undefined || args.length !== ARITY[member]) return undefined;
  const operands = args.length === 1 ? listElements(first) : args.slice(0, 2);
  return operands.length === 0 ? undefined : { operands, combiner };
}

function startsStatement(call: NodeRecord): boolean {
  const [start] = rangeOf(call);
  let current = parentOf(call);
  while (current !== undefined && rangeOf(current)[0] === start) {
    if (current['type'] === 'ExpressionStatement') return true;
    current = parentOf(current);
  }
  return false;
}

function isUnsafePlace(scan: Scan, call: NodeRecord): boolean {
  const isOptional = parentOf(call)?.['type'] === 'ChainExpression';
  const hidden = variableAtName(scan, call, 'undefined')?.defs.length ?? 0;
  return isOptional || hidden > 0 || startsStatement(call) || isReadAsOption(scan, call);
}

function isCombinable(scan: Scan, call: NodeRecord, parts: Parts): boolean {
  const { operands, combiner } = parts;
  const named = combiner === undefined || combiner['type'] === 'Identifier';
  const stable = operands.every((node) => isStableSubject(scan, node));
  return named && stable && !isUnsafePlace(scan, call);
}

const partsOfUnion = (type: Type): readonly Type[] => (type.isUnion() ? type.types : [type]);

function presentTypes(checker: TypeChecker, part: Type): readonly Type[] {
  if (isOptionConstituent(checker, part)) return typeArgumentsOf(checker, part);
  const value = hasKindTag(checker, part) ? part.getProperty('value') : undefined;
  return value === undefined ? [part] : [checker.getTypeOfSymbol(value)];
}

function mayHoldNull(scan: Scan, node: NodeRecord): boolean {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, node);
  if (checker === undefined || type === undefined) return true;
  return isEffectOption(checker, type)
    ? optionValueCanBeNull(checker, type, scan.strict)
    : !excludesMember(checker, type, checker.getNullType(), scan.strict);
}

function taggedValuesOf(scan: Scan, node: NodeRecord): readonly Type[] {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, node);
  if (checker === undefined || type === undefined) return [];
  return partsOfUnion(type).flatMap((part) => presentTypes(checker, part));
}

function operandOf(scan: Scan, node: NodeRecord): Operand {
  const decided = isReadAsDeclared(scan, node)
    ? clearFormOf(scan, typeOfNode(scan, node))
    : 'undecided';
  return {
    name: identifierName(node) ?? '',
    decided,
    nullable: mayHoldNull(scan, node),
    taggedValues: decided === 'union' ? taggedValuesOf(scan, node) : [],
  };
}

function representationOfCombiner(scan: Scan, combiner: NodeRecord): Representation {
  const checker = checkerOf(scan);
  const signatures = typeOfNode(scan, combiner)?.getCallSignatures() ?? [];
  const [signature] = signatures;
  if (checker === undefined || signature === undefined || signatures.length > 1) return 'undecided';
  if (signature.typeParameters !== undefined) return 'undecided';
  return representationOfValues(
    checker,
    [checker.getReturnTypeOfSignature(signature)],
    scan.strict,
  );
}

function representationOfFirst(scan: Scan, operands: readonly Operand[]): Representation {
  const checker = checkerOf(scan);
  const values = operands.flatMap(({ taggedValues }) => taggedValues);
  if (checker === undefined || values.length === 0) return 'plain';
  return representationOfValues(checker, values, scan.strict);
}

function ownRepresentation(
  scan: Scan,
  call: NodeRecord,
  member: CombineMember,
  operands: readonly Operand[],
  combiner: NodeRecord | undefined,
): Representation {
  if (isRecord(call['typeArguments'])) return representationOfOperand(scan, call);
  if (combiner !== undefined) return representationOfCombiner(scan, combiner);
  return member === 'firstSomeOf' ? representationOfFirst(scan, operands) : 'plain';
}

function expectsList(scan: Scan, { expected }: Place): boolean {
  const checker = checkerOf(scan);
  if (checker === undefined || expected === undefined) return false;
  return partsOfUnion(expected)
    .flatMap((part) => presentTypes(checker, part))
    .flatMap(partsOfUnion)
    .some((type) => checker.isTupleType(type) || checker.isArrayType(type));
}

function presentTest({ name, decided }: Operand): string {
  return decided === 'plain' ? `${name} !== undefined` : `${name}.kind === 'some'`;
}

function valueText({ name, decided }: Operand): string {
  return decided === 'plain' ? name : `${name}.value`;
}

function someText(result: Representation, value: string): string {
  return result === 'plain' ? value : unionText('some', value);
}

function noneText(result: Representation): string {
  return result === 'plain' ? 'undefined' : unionText('none', '');
}

function firstPresentText(operands: readonly Operand[], result: Representation): string {
  const coalesces = operands.every(({ decided, nullable }) => decided === 'plain' && !nullable);
  if (result === 'plain' && coalesces) return operands.map(({ name }) => name).join(' ?? ');
  const branches = operands.map(
    (operand) => `${presentTest(operand)} ? ${someText(result, valueText(operand))}`,
  );
  return [...branches, noneText(result)].join(' : ');
}

function combinedValue(
  operands: readonly Operand[],
  combiner: NodeRecord | undefined,
  isList: boolean,
): string {
  const values = operands.map(valueText).join(', ');
  if (combiner !== undefined) return `${identifierName(combiner) ?? ''}(${values})`;
  return isList ? `[${values}]` : `[${values}] as const`;
}

function resultOf(
  scan: Scan,
  call: NodeRecord,
  place: Place,
  own: () => Representation,
): Representation {
  if (!place.isCertain) return 'undecided';
  const { expected } = place;
  if (expected !== undefined) return representationOfExpected(scan, expected) ?? own();
  const decided = own();
  return fitsJoins(scan, call, decided) ? decided : 'undecided';
}

export function combineFinding(scan: Scan, call: NodeRecord, member: CombineMember): Finding {
  const parts = partsOf(call, member);
  if (parts === undefined || !isCombinable(scan, call, parts)) {
    return { node: call, messageId: 'fallbackShape' };
  }
  if (scan.typed === undefined) return { node: call, messageId: 'needsTypes' };
  const { combiner } = parts;
  const operands = parts.operands.map((node) => operandOf(scan, node));
  const place = placeOf(scan, call, LISTS.has(member));
  const result = resultOf(scan, call, place, () =>
    ownRepresentation(scan, call, member, operands, combiner),
  );
  if (result === 'undecided' || operands.some(({ decided }) => decided === 'undecided')) {
    return { node: call, messageId: 'fallbackRepresentation' };
  }
  const kept = combiner === undefined ? parts.operands : [...parts.operands, combiner];
  if (commentOutside(scan, call, kept)) return { node: call, messageId: 'fallbackShape' };
  const value = combinedValue(operands, combiner, expectsList(scan, place));
  const text =
    member === 'firstSomeOf'
      ? firstPresentText(operands, result)
      : `${operands.map(presentTest).join(' && ')} ? ${someText(result, value)} : ${noneText(result)}`;
  return { node: call, messageId: 'autoCombine', edit: editOf(call, wrapInContext(call, text)) };
}
