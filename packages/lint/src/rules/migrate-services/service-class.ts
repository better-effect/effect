import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { callTypeArgs } from './edits.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** What a class that extends an Effect context constructor looks like. */
export interface ServiceClass {
  /** `Context.Reference` classes have defaults and no automatic migration. */
  readonly kind: 'service' | 'reference';
  /** Second type argument of the service (the shape), when present. */
  readonly shape: NodeRecord | undefined;
}

function contextMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(node), bindings);
  return use?.module === 'Context' ? use.member : undefined;
}

/** Reads `extends Context.Service<X, S>()('k')`, `extends Context.Tag('k')<X, S>()` and `extends Context.Reference<X>(...)`. */
export function readServiceClass(node: NodeRecord, bindings: Bindings): ServiceClass | undefined {
  const outer = node['superClass'];
  if (!isRecord(outer) || outer['type'] !== 'CallExpression') return undefined;
  const reference = contextMember(outer['callee'], bindings);
  if (reference === 'Reference') return { kind: 'reference', shape: undefined };
  const inner = outer['callee'];
  if (!isRecord(inner) || inner['type'] !== 'CallExpression') return undefined;
  const head = contextMember(inner['callee'], bindings);
  if (head === 'Service') return { kind: 'service', shape: callTypeArgs(inner)[1] };
  if (head === 'Tag') return { kind: 'service', shape: callTypeArgs(outer)[1] };
  return undefined;
}

/** Interface or alias declaration text for a service class with the given shape. */
export function declarationText(
  sourceCode: SourceCode,
  klass: NodeRecord,
  shape: NodeRecord,
): string | undefined {
  const id = klass['id'];
  if (!isRecord(id) || typeof id['name'] !== 'string') return undefined;
  const parameters = isRecord(klass['typeParameters'])
    ? sourceCode.getText(asNode(klass['typeParameters']))
    : '';
  const shapeText = sourceCode.getText(asNode(shape));
  return shape['type'] === 'TSTypeLiteral'
    ? `interface ${id['name']}${parameters} ${shapeText}`
    : `type ${id['name']}${parameters} = ${shapeText};`;
}
