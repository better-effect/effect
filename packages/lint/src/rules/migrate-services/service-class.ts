import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { typeArgsOf } from '../../kit/op-spec.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** What a class that extends an Effect context constructor looks like. */
export interface ServiceClass {
  /** `Context.Reference` classes carry a default value that becomes an exported factory entry. */
  readonly kind: 'service' | 'reference';
  /** Second type argument of the service (the shape), when present. */
  readonly shape: NodeRecord | undefined;
  /** `defaultValue` option of a `Context.Reference`, when present. */
  readonly defaultValue: NodeRecord | undefined;
}

function contextMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(node), bindings);
  return use?.module === 'Context' ? use.member : undefined;
}

function defaultValueOf(options: unknown): NodeRecord | undefined {
  if (!isRecord(options) || options['type'] !== 'ObjectExpression') return undefined;
  for (const property of options['properties'] as readonly NodeRecord[]) {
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

/** Reads `extends Context.Service<X, S>()('k')`, `extends Context.Tag('k')<X, S>()` and `extends Context.Reference<X, S>()('k', { defaultValue })`. */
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
    const options = (outer['arguments'] as readonly unknown[])[1];
    return {
      kind: 'reference',
      shape: typeArgsOf(inner)[1],
      defaultValue: defaultValueOf(options),
    };
  }
  return undefined;
}

/** True when `declarator` is the only declarator of `declaration` and initialises it with `call`. */
function isSoleDeclarator(
  declarator: NodeRecord | undefined,
  declaration: NodeRecord | undefined,
  call: NodeRecord,
): boolean {
  return (
    declarator?.['type'] === 'VariableDeclarator' &&
    declarator['init'] === call &&
    declaration?.['type'] === 'VariableDeclaration' &&
    (declaration['declarations'] as readonly unknown[]).length === 1
  );
}

/** The identifier of `const X = <call>` when it is the only declarator of its statement, with that statement. */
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

/**
 * Alias text for `const X = Context.GenericTag<Shape>('k')` (or `<Id, Shape>`), and the range of the whole
 * declaration, or undefined when the call has another shape.
 */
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
