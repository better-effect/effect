import { identifierName, isRecord, nodesOf, pushChildNodes, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { membersOf, unwrapped } from '../../kit/local-binding.ts';

export interface ReportingSite {
  readonly key: NodeRecord;
  readonly field: string;
}

const FIELD_MEMBERS: ReadonlySet<string> = new Set([
  'PropertyDefinition',
  'TSAbstractPropertyDefinition',
  'AccessorProperty',
  'TSAbstractAccessorProperty',
]);

const METHOD_MEMBERS: ReadonlySet<string> = new Set([
  'MethodDefinition',
  'TSAbstractMethodDefinition',
]);

const OWN_THIS_BOUNDARIES: ReadonlySet<string> = new Set([
  'FunctionExpression',
  'FunctionDeclaration',
  'ClassExpression',
  'ClassDeclaration',
]);

function keySites(member: NodeRecord): readonly ReportingSite[] {
  const key = member['key'];
  if (member['computed'] === true || !isRecord(key)) return [];
  const field = key['type'] === 'Literal' ? key['value'] : identifierName(key);
  return typeof field === 'string' ? [{ key, field }] : [];
}

function declaresField(member: NodeRecord): boolean {
  const type = String(member['type']);
  return FIELD_MEMBERS.has(type) || (METHOD_MEMBERS.has(type) && member['kind'] === 'get');
}

export function classBodySites(cls: NodeRecord): readonly ReportingSite[] {
  return membersOf(cls['body']).filter(declaresField).flatMap(keySites);
}

function implementationOf(cls: NodeRecord): NodeRecord | undefined {
  return membersOf(cls['body'])
    .filter((member) => member['type'] === 'MethodDefinition' && member['kind'] === 'constructor')
    .map((member) => member['value'])
    .filter(isRecord)
    .find((fn) => isRecord(fn['body']));
}

function parameterSites(param: NodeRecord): readonly ReportingSite[] {
  const parameter = param['parameter'];
  if (param['type'] !== 'TSParameterProperty' || !isRecord(parameter)) return [];
  const key = parameter['type'] === 'AssignmentPattern' ? parameter['left'] : parameter;
  const field = identifierName(key);
  return isRecord(key) && field !== undefined ? [{ key, field }] : [];
}

function assignedSites(node: NodeRecord): readonly ReportingSite[] {
  if (node['type'] !== 'AssignmentExpression') return [];
  const target = unwrapped(node['left']);
  if (target?.['type'] !== 'MemberExpression' || target['computed'] === true) return [];
  if (unwrapped(target['object'])?.['type'] !== 'ThisExpression') return [];
  const key = target['property'];
  const field = identifierName(key);
  return isRecord(key) && field !== undefined ? [{ key, field }] : [];
}

function writeSites(body: unknown): readonly ReportingSite[] {
  const found: ReportingSite[] = [];
  const stack: NodeRecord[] = isRecord(body) ? [body] : [];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    if (OWN_THIS_BOUNDARIES.has(String(node['type']))) continue;
    found.push(...assignedSites(node));
    pushChildNodes(stack, node);
  }
  return found;
}

export function constructorSites(cls: NodeRecord): readonly ReportingSite[] {
  const fn = implementationOf(cls);
  if (fn === undefined) return [];
  return [...nodesOf(fn['params']).flatMap(parameterSites), ...writeSites(fn['body'])];
}

export function dataTypeSites(data: unknown): readonly ReportingSite[] {
  if (!isRecord(data) || data['type'] !== 'TSTypeLiteral') return [];
  return nodesOf(data['members'])
    .filter((member) => member['type'] === 'TSPropertySignature')
    .flatMap(keySites);
}

export function siteStart(site: ReportingSite): number {
  return rangeOf(site.key)[0];
}
