import type { Symbol as TsSymbol, Type } from 'typescript';
import { asNode, enclosing, identifierName, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { isUnknownType, typeArgumentsOf, typeTestOf } from '../../kit/type-flags.ts';
import { contextualTypeOf } from './bridges.ts';
import {
  annotationType,
  declaredFormOf,
  formOf,
  isUnwrapping,
  memberType,
  nameType,
  openParameterOf,
  returnTypeOf,
  signatureOf,
  timesWritten,
  unaliased,
} from './combine-declared.ts';
import { checkerOf, typeOfNode } from './representation.ts';
import type { Scan } from './representation.ts';

export interface Place {
  readonly expected: Type | undefined;
  readonly isCertain: boolean;
}

type Reader = (parent: NodeRecord, value: NodeRecord) => boolean;
type Step = (scan: Scan, parent: NodeRecord, value: NodeRecord) => Type | undefined;

const CASTS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'AwaitExpression',
]);
const CONTAINERS: ReadonlySet<string> = new Set([
  'ArrayExpression',
  'ObjectExpression',
  'Property',
  'SpreadElement',
]);
export const FUNCTIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);
const CALLS: ReadonlySet<string> = new Set(['CallExpression', 'NewExpression']);
const PATTERNS: ReadonlySet<string> = new Set(['ObjectPattern', 'ArrayPattern']);
const HOLDERS: ReadonlySet<string> = new Set(['Array', 'Effect', 'Promise']);

const isPattern = (node: unknown): boolean => isRecord(node) && PATTERNS.has(String(node['type']));

const READERS: ReadonlyMap<string, Reader> = new Map<string, Reader>([
  ['MemberExpression', (parent, value) => parent['object'] === value],
  ['YieldExpression', (parent) => parent['delegate'] === true],
  ['SpreadElement', () => true],
  ['ForOfStatement', (parent, value) => parent['right'] === value],
  ['ForInStatement', (parent, value) => parent['right'] === value],
  ['BinaryExpression', (parent, value) => parent['operator'] === 'in' && parent['right'] === value],
  ['VariableDeclarator', (parent) => isPattern(parent['id'])],
  ['AssignmentExpression', (parent) => parent['operator'] !== '=' || isPattern(parent['left'])],
  ['AssignmentPattern', () => true],
  ['LogicalExpression', (parent, value) => parent['right'] === value],
]);

function passesOn(node: NodeRecord, parent: NodeRecord): boolean {
  const type = parent['type'];
  if (type === 'ConditionalExpression') return parent['test'] !== node;
  if (type === 'SequenceExpression') return nodesOf(parent['expressions']).at(-1) === node;
  return type === 'TSNonNullExpression' || type === 'LogicalExpression';
}

function carriesValue(node: NodeRecord, parent: NodeRecord): boolean {
  if (parent['type'] === 'AssignmentExpression') return parent['right'] === node;
  return passesOn(node, parent) || CASTS.has(String(parent['type']));
}

function hasReader(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  if (READERS.get(String(parent['type']))?.(parent, node) === true) return true;
  return carriesValue(node, parent) && hasReader(parent);
}

function elementType(scan: Scan, list: Type | undefined, index: number): Type | undefined {
  const checker = checkerOf(scan);
  if (checker === undefined || list === undefined) return undefined;
  if (openParameterOf(scan, list) !== undefined) return list;
  const type = checker.getNonNullableType(list);
  return typeArgumentsOf(checker, type)[checker.isTupleType(type) ? index : 0];
}

function isRest(parameter: TsSymbol | undefined): boolean {
  const declaration = parameter?.valueDeclaration;
  if (declaration === undefined || !('dotDotDotToken' in declaration)) return false;
  return declaration.dotDotDotToken !== undefined;
}

function parameterType(scan: Scan, call: NodeRecord, value: NodeRecord): Type | undefined {
  const args = nodesOf(call['arguments']);
  const index = args.indexOf(value);
  const isSpread = args.some((argument) => argument['type'] === 'SpreadElement');
  if (index < 0 || isSpread) return undefined;
  const parameters = signatureOf(scan, call)?.parameters ?? [];
  const parameter = parameters[index] ?? parameters.at(-1);
  const declaration = parameter?.valueDeclaration;
  const type =
    declaration === undefined ? undefined : checkerOf(scan)?.getTypeAtLocation(declaration);
  return isRest(parameter) ? elementType(scan, type, index - parameters.length + 1) : type;
}

export function resultType(scan: Scan, type: Type): Type | undefined {
  const checker = checkerOf(scan);
  const [signature, ...others] = checker?.getNonNullableType(type).getCallSignatures() ?? [];
  if (checker === undefined || signature === undefined || others.length > 0) return undefined;
  const written = signature.declaration?.type;
  return written === undefined ? signature.getReturnType() : checker.getTypeAtLocation(written);
}

export function bodyType(scan: Scan, fn: NodeRecord, result: Type | undefined): Type | undefined {
  const checker = checkerOf(scan);
  const isGenerator = fn['generator'] === true;
  if (checker === undefined || result === undefined) return undefined;
  if (!isGenerator && fn['async'] !== true) return result;
  return typeArgumentsOf(checker, result)[isGenerator ? 1 : 0];
}

function returnedType(scan: Scan, fn: NodeRecord): Type | undefined {
  const written = fn['returnType'];
  if (isRecord(written)) return bodyType(scan, fn, annotationType(scan, written));
  const type = fn['type'] === 'FunctionDeclaration' ? undefined : declaredTypeAt(scan, fn);
  if (type === undefined || openParameterOf(scan, type) !== undefined) return type;
  return bodyType(scan, fn, resultType(scan, type));
}

function assignedType(scan: Scan, parent: NodeRecord, value: NodeRecord): Type | undefined {
  const left = parent['left'];
  if (!isRecord(left)) return undefined;
  if (left['type'] === 'Identifier') return nameType(scan, left);
  return left['type'] === 'MemberExpression' && isRecord(left['object'])
    ? memberType(scan, typeOfNode(scan, left['object']), left)
    : contextualTypeOf(scan, value);
}

const annotated = (scan: Scan, node: unknown): Type | undefined =>
  isRecord(node) ? annotationType(scan, node['typeAnnotation']) : undefined;
const ownAnnotation: Step = (scan, parent) => annotated(scan, parent);

const STEPS: ReadonlyMap<string, Step> = new Map<string, Step>([
  ['CallExpression', parameterType],
  ['NewExpression', parameterType],
  ['ArrowFunctionExpression', returnedType],
  ['AssignmentExpression', assignedType],
  ['VariableDeclarator', (scan, declarator) => annotated(scan, declarator['id'])],
  ['AssignmentPattern', (scan, pattern) => annotated(scan, pattern['left'])],
  ['PropertyDefinition', ownAnnotation],
  ['TSAsExpression', ownAnnotation],
  ['TSSatisfiesExpression', ownAnnotation],
  ['TSTypeAssertion', ownAnnotation],
  [
    'ArrayExpression',
    (scan, list, value) =>
      elementType(scan, declaredTypeAt(scan, list), nodesOf(list['elements']).indexOf(value)),
  ],
  [
    'Property',
    (scan, property) => {
      const owner = parentOf(property);
      return owner === undefined
        ? undefined
        : memberType(scan, declaredTypeAt(scan, owner), property);
    },
  ],
  [
    'ReturnStatement',
    (scan, statement) => {
      const fn = enclosing(statement, (outer) => FUNCTIONS.has(String(outer['type'])));
      return fn === undefined ? undefined : returnedType(scan, fn);
    },
  ],
]);

function stepTypeAt(scan: Scan, node: NodeRecord): Type | undefined {
  const parent = parentOf(node);
  if (parent === undefined) return undefined;
  if (passesOn(node, parent)) return stepTypeAt(scan, parent);
  return STEPS.get(String(parent['type']))?.(scan, parent, node);
}

function declaredTypeAt(scan: Scan, node: NodeRecord): Type | undefined {
  const type = stepTypeAt(scan, node);
  return type === undefined ? undefined : outerTypeOf(scan, node, type);
}

function declaresNothing(scan: Scan, type: Type): boolean {
  const checker = checkerOf(scan);
  if (checker === undefined || openParameterOf(scan, type) !== undefined) return true;
  return isUnknownType(checker, type) || typeTestOf(checker, 'getAnyType')?.(type) === true;
}

function isOwnedBy(scan: Scan, parameter: Type, call: NodeRecord): boolean {
  const owner = parameter.getSymbol()?.declarations?.[0]?.parent;
  if (owner === undefined || !CALLS.has(String(call['type']))) return false;
  return signatureOf(scan, call)?.declaration === owner;
}

function ownerOf(scan: Scan, node: NodeRecord, parameter: Type): NodeRecord | undefined {
  return enclosing(node, (outer) => isOwnedBy(scan, parameter, outer));
}

function isShared(scan: Scan, node: NodeRecord, parameter: Type): boolean {
  const owner = ownerOf(scan, node, parameter);
  const declaration = owner === undefined ? undefined : signatureOf(scan, owner)?.declaration;
  return declaration === undefined || timesWritten(parameter, declaration.parameters) > 1;
}

function isAlone(open: Type, parameter: Type): boolean {
  return (open.isUnion() ? open.types : [open]).every(
    (part) => part === parameter || part.getSymbol()?.getName() === 'PromiseLike',
  );
}

function holdsParameter(argument: Type | undefined, parameter: Type): boolean {
  if (argument === parameter) return true;
  return (
    argument?.aliasSymbol?.getName() === 'Awaited' && argument.aliasTypeArguments?.[0] === parameter
  );
}

function isHeld(scan: Scan, returned: Type, parameter: Type): boolean {
  const checker = checkerOf(scan);
  if (checker === undefined || !HOLDERS.has(returned.getSymbol()?.getName() ?? '')) return false;
  return typeArgumentsOf(checker, returned).some((argument) => holdsParameter(argument, parameter));
}

function isReadableResult(scan: Scan, call: NodeRecord, parameter: Type): boolean {
  const returned = returnTypeOf(scan, call);
  if (returned === undefined) return false;
  const written = signatureOf(scan, call)?.declaration?.type;
  const times = written === undefined ? 1 : timesWritten(parameter, [written]);
  if (times === 0) return true;
  return times === 1 && (returned === parameter || isHeld(scan, returned, parameter));
}

function sameArgument(scan: Scan, returned: Type, outer: Type, parameter: Type): Type | undefined {
  const checker = checkerOf(scan);
  const symbol = returned.getSymbol();
  if (checker === undefined || symbol === undefined) return undefined;
  const type = checker.getNonNullableType(outer);
  const index = typeArgumentsOf(checker, returned).findIndex((argument) =>
    holdsParameter(argument, parameter),
  );
  return type.getSymbol() === symbol ? typeArgumentsOf(checker, type)[index] : undefined;
}

function projectedType(scan: Scan, returned: Type, outer: Type, parameter: Type): Type | undefined {
  const project = (type: Type): Type | undefined =>
    returned === parameter ? type : sameArgument(scan, returned, type, parameter);
  const type = project(outer);
  const declared = project(unaliased(scan, outer));
  return formOf(scan, type) === declaredFormOf(scan, declared) ? type : undefined;
}

function unwrappedType(scan: Scan, returned: Type, outer: Type, parameter: Type): Type | undefined {
  const checker = checkerOf(scan);
  if (checker === undefined) return undefined;
  const [value] = typeArgumentsOf(checker, returned);
  const isCertain = formOf(scan, outer) === declaredFormOf(scan, outer);
  return isCertain && holdsParameter(value, parameter) ? outer : undefined;
}

function freeType(scan: Scan, holder: NodeRecord, outer: Type, open: Type): Type | undefined {
  const parameter = openParameterOf(scan, outer);
  return parameter !== undefined && isShared(scan, holder, parameter) ? undefined : open;
}

function typeThroughCall(
  scan: Scan,
  call: NodeRecord,
  parameter: Type,
  open: Type,
): Type | undefined {
  const parent = parentOf(call);
  const isUnwrapped = parent !== undefined && isUnwrapping(parent);
  const holder = isUnwrapped ? parent : call;
  const outer = declaredTypeAt(scan, holder);
  if (outer === undefined) return contextualTypeOf(scan, holder) === undefined ? open : undefined;
  if (declaresNothing(scan, outer)) return freeType(scan, holder, outer, open);
  const returned = returnTypeOf(scan, call);
  if (returned === undefined) return undefined;
  const project = isUnwrapped ? unwrappedType : projectedType;
  const type = project(scan, returned, outer, parameter);
  return type === undefined ? undefined : outerTypeOf(scan, holder, type);
}

function explicitType(scan: Scan, written: NodeRecord, node: NodeRecord): Type | undefined {
  const type = contextualTypeOf(scan, node);
  const isWritten = nodesOf(written['params']).every(
    (argument) => annotationType(scan, argument) !== undefined,
  );
  return isWritten && formOf(scan, type) === declaredFormOf(scan, type) ? type : undefined;
}

function outerTypeOf(scan: Scan, node: NodeRecord, open: Type): Type | undefined {
  const parameter = openParameterOf(scan, open);
  if (parameter === undefined) return open;
  const call = ownerOf(scan, node, parameter);
  if (call === undefined || !isAlone(open, parameter)) return undefined;
  const written = call['typeArguments'];
  if (isRecord(written)) return explicitType(scan, written, node);
  return isReadableResult(scan, call, parameter)
    ? typeThroughCall(scan, call, parameter, open)
    : undefined;
}

function isPipe(scan: Scan, callee: NodeRecord): boolean {
  const binding = scan.bindings.get(identifierName(callee) ?? '');
  const isRootPipe = binding?.source === 'effect' && binding.module === 'pipe';
  return isRootPipe || resolveEffectMember(asNode(callee), scan.bindings)?.member === 'pipe';
}

function isEffectArgument(scan: Scan, node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  if (carriesValue(node, parent) || CONTAINERS.has(String(parent['type']))) {
    return isEffectArgument(scan, parent);
  }
  const callee = parent['callee'];
  if (parent['type'] !== 'CallExpression' || !isRecord(callee) || callee === node) return false;
  if (isPipe(scan, callee)) return true;
  if (resolveEffectMember(asNode(callee), scan.bindings) === undefined) return false;
  const type = parameterType(scan, parent, node);
  return type === undefined || openParameterOf(scan, type) === undefined;
}

export function isReadAsOption(scan: Scan, call: NodeRecord): boolean {
  return hasReader(call) || (scan.typed !== undefined && isEffectArgument(scan, call));
}

function openPlaceOf(scan: Scan, call: NodeRecord, declared: Type, isList: boolean): Place {
  const outer = outerTypeOf(scan, call, declared);
  const parameter = outer === undefined ? undefined : openParameterOf(scan, outer);
  const isFixed = isList && parameter !== undefined && isShared(scan, call, parameter);
  return {
    expected: parameter === undefined ? outer : undefined,
    isCertain: outer !== undefined && !isFixed,
  };
}

export function placeOf(scan: Scan, call: NodeRecord, isList: boolean): Place {
  const declared = stepTypeAt(scan, call);
  if (declared !== undefined && openParameterOf(scan, declared) !== undefined) {
    return openPlaceOf(scan, call, declared, isList);
  }
  const expected = contextualTypeOf(scan, call);
  const form = formOf(scan, expected);
  const isFound = declared !== undefined || form !== undefined;
  return {
    expected: isFound ? expected : undefined,
    isCertain: form === undefined || form === declaredFormOf(scan, declared),
  };
}
