import {
  asNode,
  childNodes,
  identifierName,
  isRecord,
  nodesOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { superTypeArgs } from '../../kit/text.ts';

export interface ReportingSite {
  readonly field: string;
  readonly key: NodeRecord;
}

const FUNCTION_BOUNDARIES: ReadonlySet<string> = new Set([
  'FunctionExpression',
  'FunctionDeclaration',
  'ClassDeclaration',
  'ClassExpression',
]);

const FIELD_KINDS: ReadonlySet<string> = new Set([
  'PropertyDefinition',
  'TSAbstractPropertyDefinition',
]);

function nameOfKey(node: NodeRecord, keyOf: 'key' | 'property'): string | undefined {
  if (node['computed'] === true) return undefined;
  const key = node[keyOf];
  return identifierName(key) ?? stringTextOf(key);
}

function siteOf(
  key: unknown,
  name: string | undefined,
  fields: ReadonlySet<string>,
): ReportingSite[] {
  return name !== undefined && fields.has(name) && isRecord(key) ? [{ field: name, key }] : [];
}

function bodyOf(cls: NodeRecord): readonly NodeRecord[] {
  const body = cls['body'];
  return isRecord(body) ? nodesOf(body['body']) : [];
}

function parameterPropertySites(member: NodeRecord, fields: ReadonlySet<string>): ReportingSite[] {
  if (member['type'] !== 'MethodDefinition' || member['kind'] !== 'constructor') return [];
  const fn = member['value'];
  const params = isRecord(fn) ? nodesOf(fn['params']) : [];
  return params.flatMap((param) => {
    if (param['type'] !== 'TSParameterProperty') return [];
    const target = param['parameter'];
    const bound =
      isRecord(target) && target['type'] === 'AssignmentPattern' ? target['left'] : target;
    return siteOf(bound, identifierName(bound), fields);
  });
}

function memberSites(member: NodeRecord, fields: ReadonlySet<string>): ReportingSite[] {
  const type = member['type'];
  const isField = typeof type === 'string' && FIELD_KINDS.has(type);
  const isGetter = type === 'MethodDefinition' && member['kind'] === 'get';
  if (isField || isGetter) return siteOf(member['key'], nameOfKey(member, 'key'), fields);
  return parameterPropertySites(member, fields);
}

export function classBodySites(
  cls: NodeRecord,
  fields: ReadonlySet<string>,
): readonly ReportingSite[] {
  return bodyOf(cls).flatMap((member) => memberSites(member, fields));
}

function thisAssignmentSites(node: NodeRecord, fields: ReadonlySet<string>): ReportingSite[] {
  const left = node['left'];
  if (!isRecord(left) || left['type'] !== 'MemberExpression') return [];
  const object = left['object'];
  if (!isRecord(object) || object['type'] !== 'ThisExpression') return [];
  return siteOf(left['property'], nameOfKey(left, 'property'), fields);
}

function assignedThisSites(node: NodeRecord, fields: ReadonlySet<string>): ReportingSite[] {
  const own = node['type'] === 'AssignmentExpression' ? thisAssignmentSites(node, fields) : [];
  const nested = childNodes(node)
    .filter((child) => !FUNCTION_BOUNDARIES.has(String(child['type'])))
    .flatMap((child) => assignedThisSites(child, fields));
  return [...own, ...nested];
}

export function constructorSites(
  cls: NodeRecord,
  fields: ReadonlySet<string>,
): readonly ReportingSite[] {
  const ctor = bodyOf(cls).find(
    (member) => member['type'] === 'MethodDefinition' && member['kind'] === 'constructor',
  );
  const fn = ctor?.['value'];
  return isRecord(fn) && isRecord(fn['body']) ? assignedThisSites(fn['body'], fields) : [];
}

function typeArgsOf(node: unknown): readonly unknown[] {
  if (!isRecord(node)) return [];
  const args = node['typeArguments'];
  return isRecord(args) ? nodesOf(args['params']) : [];
}

function fieldSignatureSites(literal: NodeRecord, fields: ReadonlySet<string>): ReportingSite[] {
  return nodesOf(literal['members']).flatMap((member) => {
    if (member['type'] !== 'TSPropertySignature') return [];
    return siteOf(member['key'], nameOfKey(member, 'key'), fields);
  });
}

export function dataTypeSites(
  cls: NodeRecord,
  heritage: NodeRecord,
  fields: ReadonlySet<string>,
): readonly ReportingSite[] {
  const args: unknown[] = [
    ...superTypeArgs(asNode(cls)),
    ...typeArgsOf(heritage),
    ...typeArgsOf(cls['superClass']),
  ];
  return args
    .filter(isRecord)
    .filter((arg) => arg['type'] === 'TSTypeLiteral')
    .flatMap((literal) => fieldSignatureSites(literal, fields));
}

export function siteStart(site: ReportingSite): number {
  return rangeOf(site.key)[0];
}
