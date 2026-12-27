import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { calleeOfCall } from '../../kit/call-shapes.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { typedEntry } from './layers.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface StaticLayer {
  readonly name: string;
  readonly member: string;
  readonly value: NodeRecord;
}

function layerMember(node: unknown, bindings: Bindings): string | undefined {
  const callee = calleeOfCall(node);
  if (callee?.['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'Layer' ? use.member : undefined;
}

export function isStaticLayerMember(member: NodeRecord, bindings: Bindings): boolean {
  return (
    member['type'] === 'PropertyDefinition' &&
    member['static'] === true &&
    layerMember(member['value'], bindings) !== undefined
  );
}

function propertyName(member: NodeRecord): string | undefined {
  const key = member['key'];
  if (member['computed'] === true || !isRecord(key) || key['type'] !== 'Identifier') {
    return undefined;
  }
  return typeof key['name'] === 'string' ? key['name'] : undefined;
}

function staticLayerOf(member: NodeRecord, bindings: Bindings): StaticLayer | undefined {
  const call = member['value'];
  const kind = layerMember(call, bindings);
  const name = propertyName(member);
  if (!isRecord(call) || kind === undefined || name === undefined) return undefined;
  const args = nodesOf(call['arguments']);
  const [target, value] = args;
  if (
    args.length !== 2 ||
    target?.['type'] !== 'ThisExpression' ||
    value === undefined ||
    value['type'] === 'SpreadElement'
  ) {
    return undefined;
  }
  return { name, member: kind, value };
}

export type ConstHead = 'export const' | 'const';

const EXPORTED_CONST: ConstHead = 'export const';

export function constHeadAt(declaration: NodeRecord): ConstHead {
  const parent = parentOf(declaration)?.['type'];
  return parent === 'BlockStatement' || parent === 'StaticBlock' || parent === 'SwitchCase'
    ? 'const'
    : EXPORTED_CONST;
}

export function factoryConstName(className: string, member: string): string {
  return `${depKey(className)}${member.charAt(0).toUpperCase()}${member.slice(1)}`;
}

export function staticLayerNames(
  sourceCode: SourceCode,
  className: string,
  members: readonly NodeRecord[],
  bindings: Bindings,
): readonly string[] | undefined {
  if (members.length === 0 || !members.every((member) => isStaticLayerMember(member, bindings))) {
    return undefined;
  }
  if (factoryConstants(sourceCode, className, members, bindings) === undefined) return undefined;
  return members.flatMap((member) => {
    const name = staticLayerOf(member, bindings)?.name;
    return name === undefined ? [] : [name];
  });
}

export function factoryConstants(
  sourceCode: SourceCode,
  className: string,
  members: readonly NodeRecord[],
  bindings: Bindings,
  head: ConstHead = EXPORTED_CONST,
): string | undefined {
  const key = depKey(className);
  const lines: string[] = [];
  for (const member of members) {
    const layer = staticLayerOf(member, bindings);
    if (layer === undefined) return undefined;
    const entry = typedEntry(sourceCode, layer.member, key, layer.value, className);
    if (entry === undefined) return undefined;
    const constant = factoryConstName(className, layer.name);
    lines.push(`${head} ${constant} = {\n  ${entry},\n};`);
  }
  return lines.join('\n');
}
