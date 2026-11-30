import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { entryFor } from './layers.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Static layer member of a service class: its name, the layer constructor and the value that builds the service. */
interface StaticLayer {
  readonly name: string;
  readonly member: string;
  readonly value: NodeRecord;
}

function layerMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    return undefined;
  }
  const callee = node['callee'];
  if (callee['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'Layer' ? use.member : undefined;
}

/** True for a static class property whose initializer is a `Layer.*` call. */
export function isStaticLayerMember(member: NodeRecord, bindings: Bindings): boolean {
  return (
    member['type'] === 'PropertyDefinition' &&
    member['static'] === true &&
    layerMember(member['value'], bindings) !== undefined
  );
}

/** Name of a non-computed identifier-keyed class property, or undefined. */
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
  const args = call['arguments'] as readonly NodeRecord[];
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

/** Name of the exported factory constant of a static layer member (`Delivery` and `alb` give `deliveryAlb`). */
export function factoryConstName(className: string, member: string): string {
  return `${depKey(className)}${member.charAt(0).toUpperCase()}${member.slice(1)}`;
}

/** Names of the static layer members of a class whose members all become factory constants; undefined for any other class. */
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

/**
 * Text of one exported factory constant per static layer member (`export const deliveryAlb = { delivery: () => ... };`),
 * one per line, or undefined when a member has another shape. The effect text is copied as it is (migrate-gen owns it).
 */
export function factoryConstants(
  sourceCode: SourceCode,
  className: string,
  members: readonly NodeRecord[],
  bindings: Bindings,
): string | undefined {
  const key = depKey(className);
  const lines: string[] = [];
  for (const member of members) {
    const layer = staticLayerOf(member, bindings);
    if (layer === undefined) return undefined;
    const entry = entryFor(layer.member, key, sourceCode.getText(asNode(layer.value)));
    if (entry === undefined) return undefined;
    const constant = factoryConstName(className, layer.name);
    lines.push(`export const ${constant} = {\n  ${entry},\n};`);
  }
  return lines.join('\n');
}
