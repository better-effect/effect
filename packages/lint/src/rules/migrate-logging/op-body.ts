import type { SourceCode } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import { asNode, childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { Edit } from '../../kit/edits.ts';
import { CONTEXT_MEMBER_ORDER } from '../../kit/text.ts';
import { childOf } from '../../kit/node-guards.ts';

export const LOGGER_TYPE = 'MigratedLogger';

const LOG_ENTRY = `log: ${LOGGER_TYPE}`;

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function isFunction(node: NodeRecord): boolean {
  return (
    node['type'] === 'ArrowFunctionExpression' ||
    node['type'] === 'FunctionExpression' ||
    node['type'] === 'FunctionDeclaration'
  );
}

export function enclosingFunction(from: NodeRecord): NodeRecord | undefined {
  let current = parentOf(from);
  while (current !== undefined && !isFunction(current)) current = parentOf(current);
  return current;
}

export function opSpecCall(fn: NodeRecord): NodeRecord | undefined {
  const outer = parentOf(fn);
  if (outer?.['type'] !== 'CallExpression') return undefined;
  const opCall = outer['callee'];
  return isRecord(opCall) &&
    opCall['type'] === 'CallExpression' &&
    isEmitted(nameOf(opCall['callee']), 'op')
    ? opCall
    : undefined;
}

function appendMember(sourceCode: SourceCode, literal: NodeRecord, member: string): Edit {
  const members = nodesOf(literal['members']);
  const last = members[members.length - 1];
  if (last === undefined) return { range: rangeOf(literal), text: `{ ${member} }` };
  const end = rangeOf(last)[1];
  const separator = sourceCode.text.slice(rangeOf(last)[0], end).slice(-1);
  const closed = separator === ';' || separator === ',';
  return { range: [end, end], text: closed ? ` ${member}${separator}` : `; ${member}` };
}

function depsEdits(sourceCode: SourceCode, spec: NodeRecord): readonly Edit[] | undefined {
  const members = nodesOf(spec['members']);
  const deps = members.find((member) => nameOf(member['key']) === 'deps');
  if (deps === undefined) return [appendMember(sourceCode, spec, `deps: { ${LOG_ENTRY} }`)];
  const annotation = deps['typeAnnotation'];
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (!isRecord(type)) return undefined;
  if (type['type'] !== 'TSTypeLiteral') {
    const end = rangeOf(type)[1];
    return [{ range: [end, end], text: ` & { ${LOG_ENTRY} }` }];
  }
  const entries = nodesOf(type['members']);
  if (entries.some((member) => nameOf(member['key']) === 'log')) return [];
  return [appendMember(sourceCode, type, LOG_ENTRY)];
}

function specEdits(sourceCode: SourceCode, opCall: NodeRecord): readonly Edit[] | undefined {
  const holder = opCall['typeArguments'] ?? opCall['typeParameters'];
  const params = isRecord(holder) && Array.isArray(holder['params']) ? holder['params'] : [];
  const spec: unknown = params[0];
  if (spec === undefined) {
    const callee = opCall['callee'];
    if (!isRecord(callee)) return undefined;
    const end = rangeOf(callee)[1];
    return [{ range: [end, end], text: `<{ deps: { ${LOG_ENTRY} } }>` }];
  }
  if (!isRecord(spec) || spec['type'] !== 'TSTypeLiteral') return undefined;
  return depsEdits(sourceCode, spec);
}

function countUses(
  root: NodeRecord,
  name: string,
  skipped: readonly (readonly [number, number])[],
): number {
  let count = 0;
  const walk = (current: NodeRecord): void => {
    const [start, end] = rangeOf(current);
    if (skipped.some(([from, to]) => start >= from && end <= to)) return;
    if (nameOf(current) === name) {
      const parent = parentOf(current);
      const isMember =
        parent?.['type'] === 'MemberExpression' &&
        parent['property'] === current &&
        parent['computed'] !== true;
      if (!isMember) count += 1;
    }
    for (const child of childNodes(current)) walk(child);
  };
  walk(root);
  return count;
}

function orderOf(name: string): number {
  const index = CONTEXT_MEMBER_ORDER.findIndex((member) => member === name);
  return index < 0 ? CONTEXT_MEMBER_ORDER.length : index;
}

interface ContextPlan {
  readonly edit: Edit | undefined;
  readonly depsName: string;
}

function emptyParamPlan(sourceCode: SourceCode, fn: NodeRecord): ContextPlan | undefined {
  if (isRecord(fn['typeParameters'])) return undefined;
  const open = sourceCode.text.indexOf('(', rangeOf(fn)[0]);
  const close = open < 0 ? -1 : sourceCode.text.indexOf(')', open);
  if (open < 0 || close < 0 || sourceCode.text.slice(open + 1, close).trim() !== '') {
    return undefined;
  }
  return { edit: { range: [open + 1, close], text: '{ deps }' }, depsName: 'deps' };
}

interface KeptProperty {
  readonly name: string;
  readonly text: string;
}

function keptProperties(
  sourceCode: SourceCode,
  fn: NodeRecord,
  pattern: NodeRecord,
  replaced: readonly (readonly [number, number])[],
): { readonly kept: KeptProperty[]; readonly depsName: string | undefined } | undefined {
  const kept: KeptProperty[] = [];
  let depsName: string | undefined;
  for (const property of nodesOf(pattern['properties'])) {
    const key = nameOf(property['key']);
    const value = nameOf(property['value']);
    if (property['type'] !== 'Property' || key === undefined || value === undefined) {
      return undefined;
    }
    if (key === 'deps') depsName = value;
    const body = childOf(fn, 'body');
    if (key === 'use' && (body === undefined || countUses(body, value, replaced) === 0)) continue;
    kept.push({ name: key, text: sourceCode.getText(asNode(property)) });
  }
  return { kept, depsName };
}

function patternPlan(
  sourceCode: SourceCode,
  fn: NodeRecord,
  pattern: NodeRecord,
  replaced: readonly (readonly [number, number])[],
): ContextPlan | undefined {
  const found = keptProperties(sourceCode, fn, pattern, replaced);
  if (found === undefined) return undefined;
  const { kept, depsName } = found;
  if (depsName === undefined) {
    const at = kept.findIndex((entry) => orderOf(entry.name) > orderOf('deps'));
    kept.splice(at < 0 ? kept.length : at, 0, { name: 'deps', text: 'deps' });
  }
  const text = `{ ${kept.map((entry) => entry.text).join(', ')} }`;
  const [start, end] = rangeOf(pattern);
  return {
    depsName: depsName ?? 'deps',
    edit: sourceCode.text.slice(start, end) === text ? undefined : { range: [start, end], text },
  };
}

function contextPlan(
  sourceCode: SourceCode,
  fn: NodeRecord,
  replaced: readonly (readonly [number, number])[],
): ContextPlan | undefined {
  const params = nodesOf(fn['params']);
  const pattern = params[0];
  if (pattern === undefined) return emptyParamPlan(sourceCode, fn);
  if (pattern['type'] !== 'ObjectPattern' || params.length !== 1) return undefined;
  return patternPlan(sourceCode, fn, pattern, replaced);
}

const OP_TYPE_NAME = 'Op';

function opOwner(opCall: NodeRecord): NodeRecord | undefined {
  const built = parentOf(opCall);
  const holder = built === undefined ? undefined : parentOf(built);
  if (built === undefined || holder === undefined) return undefined;
  if (holder['type'] === 'ArrowFunctionExpression' && holder['body'] === built) return holder;
  return holder['type'] === 'ReturnStatement' ? enclosingFunction(holder) : undefined;
}

function opReturnType(owner: NodeRecord | undefined): NodeRecord | undefined {
  const annotation = owner?.['returnType'];
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(type) &&
    type['type'] === 'TSTypeReference' &&
    nameOf(type['typeName']) === OP_TYPE_NAME
    ? type
    : undefined;
}

function opRequirement(owner: NodeRecord | undefined): NodeRecord | undefined {
  const type = opReturnType(owner);
  if (type === undefined) return undefined;
  const args = type['typeArguments'] ?? type['typeParameters'];
  const params: unknown = isRecord(args) ? args['params'] : undefined;
  const requirement: unknown = Array.isArray(params) ? params[2] : undefined;
  return isRecord(requirement) &&
    (requirement['type'] === 'TSTypeLiteral' || requirement['type'] === 'TSTypeReference')
    ? requirement
    : undefined;
}

function annotationEdit(sourceCode: SourceCode, opCall: NodeRecord): Edit | undefined {
  const requirement = opRequirement(opOwner(opCall));
  if (requirement === undefined || sourceCode.getText(asNode(requirement)).includes(LOGGER_TYPE)) {
    return undefined;
  }
  const end = rangeOf(requirement)[1];
  return { range: [end, end], text: ` & { ${LOG_ENTRY} }` };
}

export interface LogStatement {
  readonly statement: NodeRecord;
  readonly replacement: (depsName: string) => string;
}

export function logBodyEdits(
  sourceCode: SourceCode,
  fn: NodeRecord,
  statements: readonly LogStatement[],
): readonly Edit[] | undefined {
  const opCall = opSpecCall(fn);
  if (opCall === undefined) return undefined;
  const spec = specEdits(sourceCode, opCall);
  const context = contextPlan(
    sourceCode,
    fn,
    statements.map((entry) => rangeOf(entry.statement)),
  );
  if (spec === undefined || context === undefined) return undefined;
  const annotation = spec.length === 0 ? undefined : annotationEdit(sourceCode, opCall);
  return [
    ...spec,
    ...(annotation === undefined ? [] : [annotation]),
    ...(context.edit === undefined ? [] : [context.edit]),
    ...statements.map((entry) => ({
      range: rangeOf(entry.statement),
      text: entry.replacement(context.depsName),
    })),
  ];
}
