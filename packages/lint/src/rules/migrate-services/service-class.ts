import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { typeArgsOf } from '../../kit/op-spec.ts';
import { listOf } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export interface ServiceClass {
  readonly kind: 'service' | 'reference';

  readonly shape: NodeRecord | undefined;

  readonly defaultValue: NodeRecord | undefined;
}

function contextMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(node), bindings);
  return use?.module === 'Context' ? use.member : undefined;
}

function defaultValueOf(options: unknown): NodeRecord | undefined {
  if (!isRecord(options) || options['type'] !== 'ObjectExpression') return undefined;
  for (const property of nodesOf(options['properties'])) {
    const key = property['key'];
    if (
      property['type'] === 'Property' &&
      property['computed'] !== true &&
      isRecord(key) &&
      key['name'] === 'defaultValue' &&
      isRecord(property['value'])
    ) {
      return property['value'];
    }
  }
  return undefined;
}

export function readServiceClass(node: NodeRecord, bindings: Bindings): ServiceClass | undefined {
  const outer = node['superClass'];
  if (!isRecord(outer) || outer['type'] !== 'CallExpression') return undefined;
  const inner = outer['callee'];
  if (!isRecord(inner) || inner['type'] !== 'CallExpression') return undefined;
  const head = contextMember(inner['callee'], bindings);
  if (head === 'Service') {
    return { kind: 'service', shape: typeArgsOf(inner)[1], defaultValue: undefined };
  }
  if (head === 'Tag') {
    return { kind: 'service', shape: typeArgsOf(outer)[1], defaultValue: undefined };
  }
  if (head === 'Reference') {
    const options = listOf(outer['arguments'])[1];
    return {
      kind: 'reference',
      shape: typeArgsOf(inner)[1],
      defaultValue: defaultValueOf(options),
    };
  }
  return undefined;
}

function isSoleDeclarator(
  declarator: NodeRecord | undefined,
  declaration: NodeRecord | undefined,
  call: NodeRecord,
): boolean {
  return (
    declarator?.['type'] === 'VariableDeclarator' &&
    declarator['init'] === call &&
    declaration?.['type'] === 'VariableDeclaration' &&
    listOf(declaration['declarations']).length === 1
  );
}

function soleDeclaredIdentifier(
  call: NodeRecord,
):
  | { readonly declaration: NodeRecord; readonly id: NodeRecord; readonly name: string }
  | undefined {
  const declarator = parentOf(call);
  const declaration = declarator === undefined ? undefined : parentOf(declarator);
  const id = declarator?.['id'];
  if (!isSoleDeclarator(declarator, declaration, call) || declaration === undefined) {
    return undefined;
  }
  return isRecord(id) && id['type'] === 'Identifier' && typeof id['name'] === 'string'
    ? { declaration, id, name: id['name'] }
    : undefined;
}

export function genericTagReplacement(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
):
  | { readonly range: readonly [number, number]; readonly text: string; readonly id: NodeRecord }
  | undefined {
  if (contextMember(call['callee'], bindings) !== 'GenericTag') return undefined;
  const declared = soleDeclaredIdentifier(call);
  const typeArgs = typeArgsOf(call);
  const shape = typeArgs.length === 1 ? typeArgs[0] : typeArgs[1];
  if (declared === undefined || shape === undefined) return undefined;
  return {
    range: rangeOf(declared.declaration),
    text: `type ${declared.name} = ${sourceCode.getText(asNode(shape))};`,
    id: declared.id,
  };
}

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
