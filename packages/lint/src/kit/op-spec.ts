import type { Context, Scope, SourceCode } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
} from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { accessOfParam, hasUseStrictDirective } from './core-ops.ts';
import type { Edit } from './edits.ts';
import { isImportedCallee, scopeOf } from './imports.ts';
import { childOf, listOf } from './node-guards.ts';
import { replacesMember } from './core-callee.ts';
import type { OpContextAccess } from './core-ops.ts';

const LOOSE_TYPES: ReadonlySet<string> = new Set([
  'TSUnionType',
  'TSConditionalType',
  'TSFunctionType',
  'TSConstructorType',
]);

const UNION_BREAKERS: ReadonlySet<string> = new Set([
  'TSConditionalType',
  'TSFunctionType',
  'TSConstructorType',
]);

export function typeArgsOf(node: NodeRecord): readonly NodeRecord[] {
  for (const key of ['typeArguments', 'typeParameters']) {
    const holder = node[key];
    if (isRecord(holder) && Array.isArray(holder['params'])) {
      return listOf(holder['params']).filter(isRecord);
    }
  }
  return [];
}

export function memberInsertEdits(literal: NodeRecord, text: string): Edit[] {
  const open = rangeOf(literal)[0] + 1;
  return [{ range: [open, open], text }];
}

export function memberAppendEdits(type: NodeRecord, tail: string, wrap: boolean): Edit[] {
  const [start, end] = rangeOf(type);
  return wrap
    ? [
        { range: [start, start], text: '(' },
        { range: [end, end], text: `)${tail}` },
      ]
    : [{ range: [end, end], text: tail }];
}

function memberType(literal: NodeRecord, name: string): NodeRecord | undefined {
  for (const member of nodesOf(literal['members'])) {
    const annotation = member['typeAnnotation'];
    const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
    if (identifierName(member['key']) === name && isRecord(type)) return type;
  }
  return undefined;
}

export function specMemberEdits(
  literal: NodeRecord,
  name: string,
  parts: readonly string[],
  code: SourceCode,
): Edit[] {
  const joiner = name === 'errors' ? ' | ' : ' & ';
  const type = memberType(literal, name);
  if (type === undefined) {
    return memberInsertEdits(literal, ` ${name}: ${parts.join(joiner)};`);
  }
  const existing = code.getText(asNode(type));
  const missing = parts.filter((part) => !existing.includes(part));
  if (missing.length === 0) return [];
  return memberAppendEdits(
    type,
    `${joiner}${missing.join(joiner)}`,
    LOOSE_TYPES.has(String(type['type'])),
  );
}

function isPlainMember(member: unknown): boolean {
  if (!isRecord(member) || member['type'] !== 'TSPropertySignature') return false;
  return member['computed'] !== true && nameOrValueOf(member['key']) !== undefined;
}

function declaresName(type: unknown, className: string): boolean {
  if (!isRecord(type)) return false;
  if (type['type'] === 'TSUnionType') {
    return listOf(type['types']).some((part) => declaresName(part, className));
  }
  if (type['type'] === 'TSParenthesizedType') {
    return declaresName(type['typeAnnotation'], className);
  }
  return type['type'] === 'TSTypeReference' && identifierName(type['typeName']) === className;
}

function errorsAppendEdits(member: NodeRecord, className: string): readonly Edit[] | undefined {
  const annotation = member['typeAnnotation'];
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (member['optional'] === true || !isRecord(type)) return undefined;
  if (declaresName(type, className)) return [];
  return memberAppendEdits(type, ` | ${className}`, UNION_BREAKERS.has(String(type['type'])));
}

function literalErrorEdits(literal: NodeRecord, className: string): readonly Edit[] | undefined {
  if (literal['type'] !== 'TSTypeLiteral') return undefined;
  const members = nodesOf(literal['members']);
  if (!members.every(isPlainMember)) return undefined;
  const errors = members.find((member) => nameOrValueOf(member['key']) === 'errors');
  return errors === undefined
    ? memberInsertEdits(literal, ` errors: ${className};`)
    : errorsAppendEdits(errors, className);
}

function declareErrorEdits(builder: NodeRecord, className: string): readonly Edit[] | undefined {
  const [spec, ...more] = typeArgsOf(builder);
  if (spec !== undefined) {
    return more.length === 0 ? literalErrorEdits(spec, className) : undefined;
  }
  const callee = childOf(builder, 'callee');
  if (callee === undefined) return undefined;
  const end = rangeOf(callee)[1];
  return [{ range: [end, end], text: `<{ errors: ${className} }>` }];
}

type Variable = Scope['variables'][number];

interface Definition {
  readonly type: string;
  readonly node: NodeRecord;
  readonly name: NodeRecord;
}

function variableAt(scope: Scope | null, name: string): Variable | undefined {
  if (scope === null) return undefined;
  return scope.set.get(name) ?? variableAt(scope.upper, name);
}

function isDefinition(value: unknown): value is Definition {
  return (
    isRecord(value) &&
    typeof value['type'] === 'string' &&
    isRecord(value['node']) &&
    isRecord(value['name'])
  );
}

const definitionOf = (variable: Variable | undefined): Definition | undefined => {
  const definition = variable?.defs.at(0);
  return isDefinition(definition) ? definition : undefined;
};

const firstParamOf = (fn: NodeRecord): unknown => listOf(fn['params'])[0];

function hasPlainContext(fn: NodeRecord): boolean {
  const first = firstParamOf(fn);
  if (first === undefined) return true;
  if (!isRecord(first) || first['typeAnnotation'] != null) return false;
  return first['type'] === 'Identifier' || first['type'] === 'ObjectPattern';
}

function isOutside(node: NodeRecord, fn: NodeRecord): boolean {
  const [start, end] = rangeOf(fn);
  const [at] = rangeOf(node);
  return at < start || at >= end;
}

const hasRestProperty = (param: unknown): boolean =>
  isRecord(param) &&
  nodesOf(param['properties']).some((property) => property['type'] === 'RestElement');

const isThisParameter = (param: unknown): boolean => isRecord(param) && param['name'] === 'this';

const isStrictWithoutParameters = (fn: NodeRecord): boolean =>
  firstParamOf(fn) === undefined && hasUseStrictDirective(fn);

function isUnassignedParameter(variable: Variable | undefined, fn: NodeRecord): boolean {
  const definition = definitionOf(variable);
  if (variable === undefined || definition?.type !== 'Parameter') return false;
  if (rangeOf(definition.node)[0] !== rangeOf(fn)[0]) return false;
  if (variable.defs.some((other) => other.type === 'FunctionName')) return false;
  const declared = rangeOf(definition.name)[0];
  return variable.references.every(
    (reference) => !reference.isWrite() || rangeOf(asRecord(reference.identifier))[0] === declared,
  );
}

function isContextFail(
  access: OpContextAccess,
  variable: Variable | undefined,
  fn: NodeRecord,
): boolean {
  if (variable === undefined || !isUnassignedParameter(variable, fn)) return false;
  return access.kind === 'destructured' || !replacesMember(variable, 'fail');
}

export function reachesContextFail(
  context: Context,
  statement: NodeRecord,
  fn: NodeRecord,
): boolean {
  const first = firstParamOf(fn);
  if (isThisParameter(first) || isStrictWithoutParameters(fn)) return false;
  const existing = accessOfParam(first, 'fail');
  const variable = variableAt(scopeOf(context, statement), existing?.name ?? 'fail');
  if (existing !== undefined) return isContextFail(existing, variable, fn);
  const found = definitionOf(variable);
  if (hasRestProperty(first)) return false;
  const captured = scopeOf(context, fn)?.through.some((use) => use.identifier.name === 'fail');
  return captured === false && (found === undefined || isOutside(found.node, fn));
}

function declaredErrors(builder: NodeRecord): unknown {
  const [spec] = typeArgsOf(builder);
  if (spec?.['type'] !== 'TSTypeLiteral') return undefined;
  const errors = nodesOf(spec['members']).find(
    (member) => isPlainMember(member) && nameOrValueOf(member['key']) === 'errors',
  );
  const annotation = errors?.['typeAnnotation'];
  return isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
}

export function declaresFailure(context: Context, fn: NodeRecord, failure: NodeRecord): boolean {
  const call = parentOf(fn);
  const builder = call === undefined ? undefined : childOf(call, 'callee');
  const name = identifierName(failure);
  if (builder === undefined || name === undefined) return false;
  if (!declaresName(declaredErrors(builder), name)) return false;
  const [created, declared] = [failure, builder].map((node) =>
    variableAt(scopeOf(context, node), name),
  );
  return created === declared;
}

interface ThrownClass {
  readonly callee: NodeRecord;
  readonly fn: NodeRecord;
  readonly declaration: NodeRecord;
}

function namesTheClass(context: Context, thrown: ThrownClass, builderName: NodeRecord): boolean {
  const name = String(thrown.callee['name']);
  return [thrown.callee, builderName].every(
    (node) => definitionOf(variableAt(scopeOf(context, node), name))?.node === thrown.declaration,
  );
}

export function declarationEdits(context: Context, thrown: ThrownClass): readonly Edit[] {
  const call = parentOf(thrown.fn);
  const builder = call === undefined ? undefined : childOf(call, 'callee');
  const builderName = builder === undefined ? undefined : childOf(builder, 'callee');
  if (builder === undefined || builderName === undefined) return [];
  const safe =
    thrown.declaration['typeParameters'] == null &&
    namesTheClass(context, thrown, builderName) &&
    isImportedCallee(context, builderName) &&
    hasPlainContext(thrown.fn);
  return safe ? (declareErrorEdits(builder, String(thrown.callee['name'])) ?? []) : [];
}
