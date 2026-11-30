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

function staticLayerOf(member: NodeRecord, bindings: Bindings): StaticLayer | undefined {
  const call = member['value'];
  const kind = layerMember(call, bindings);
  const key = member['key'];
  if (
    !isRecord(call) ||
    kind === undefined ||
    member['computed'] === true ||
    !isRecord(key) ||
    key['type'] !== 'Identifier' ||
    typeof key['name'] !== 'string'
  ) {
    return undefined;
  }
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
  return { name: key['name'], member: kind, value };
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
    const constant = `${key}${layer.name.charAt(0).toUpperCase()}${layer.name.slice(1)}`;
    lines.push(`export const ${constant} = {\n  ${entry},\n};`);
  }
  return lines.join('\n');
}
