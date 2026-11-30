import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { descendantsOf, identifierName, spanningReplacement } from './edits.ts';
import type { Edit } from './edits.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Name of the op type of the better-effect core, whose third argument is the deps requirement. */
export const OP_TYPE_NAME = 'Op';

function typeArgsOf(ref: NodeRecord): readonly NodeRecord[] {
  for (const key of ['typeArguments', 'typeParameters']) {
    const holder = ref[key];
    if (isRecord(holder) && Array.isArray(holder['params'])) {
      return (holder['params'] as readonly unknown[]).filter(isRecord);
    }
  }
  return [];
}

/** Name of a service named by a bare type reference (`Store`, no type arguments), or undefined. */
function bareTypeName(node: NodeRecord | undefined): string | undefined {
  if (node === undefined || node['type'] !== 'TSTypeReference') return undefined;
  if (typeArgsOf(node).length > 0) return undefined;
  return identifierName(node['typeName']);
}

function isEffectTypeReference(ref: NodeRecord, bindings: Bindings): boolean {
  const typeName = ref['typeName'];
  if (!isRecord(typeName)) return false;
  if (identifierName(typeName) === OP_TYPE_NAME) return true;
  const use = resolveEffectMember(asNode(typeName), bindings);
  return use?.module === 'Effect' && use.member === 'Effect';
}

function declaresTypeParameter(node: NodeRecord, name: string): boolean {
  const holder = node['typeParameters'];
  if (!isRecord(holder) || !Array.isArray(holder['params'])) return false;
  return (holder['params'] as readonly unknown[]).some(
    (param) => isRecord(param) && identifierName(param['name']) === name,
  );
}

function isTypeParameterName(from: NodeRecord, name: string): boolean {
  let current = parentOf(from);
  while (current !== undefined) {
    if (declaresTypeParameter(current, name)) return true;
    current = parentOf(current);
  }
  return false;
}

/** Names one top-level statement brings into scope as a value or type: its imports, or the class or type it declares. */
function topLevelTypeNamesOf(inner: NodeRecord): readonly (string | undefined)[] {
  if (inner['type'] === 'ImportDeclaration') {
    return (inner['specifiers'] as readonly NodeRecord[]).map((specifier) =>
      identifierName(specifier['local']),
    );
  }
  const declares =
    inner['type'] === 'ClassDeclaration' ||
    inner['type'] === 'TSInterfaceDeclaration' ||
    inner['type'] === 'TSTypeAliasDeclaration';
  return declares ? [identifierName(inner['id'])] : [];
}

function topLevelTypeNames(program: NodeRecord): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of program['body'] as readonly NodeRecord[]) {
    const inner = isRecord(statement['declaration']) ? statement['declaration'] : statement;
    for (const local of topLevelTypeNamesOf(inner)) {
      if (local !== undefined) names.add(local);
    }
  }
  return names;
}

function rootOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

/** The import of `name` that becomes type-only because every use left is a type position, as an edit; undefined when none. */
function typeOnlyImportEdit(
  sourceCode: SourceCode,
  program: NodeRecord,
  name: string,
): Edit | undefined {
  for (const statement of program['body'] as readonly NodeRecord[]) {
    if (statement['type'] !== 'ImportDeclaration' || statement['importKind'] === 'type') continue;
    const specifiers = statement['specifiers'] as readonly NodeRecord[];
    const target = specifiers.find((s) => identifierName(s['local']) === name);
    if (target === undefined) continue;
    if (target['type'] !== 'ImportSpecifier' || target['importKind'] === 'type') return undefined;
    const [from, to] = rangeOf(statement);
    const usedAsValue = descendantsOf(program).some((node) => {
      if (identifierName(node) !== name) return false;
      const start = rangeOf(node)[0];
      if (start >= from && start < to) return false;
      const parent = parentOf(node);
      return !(parent?.['type'] === 'TSTypeReference' && parent['typeName'] === node);
    });
    if (usedAsValue) return undefined;
    const text = sourceCode.getText(asNode(statement));
    if (specifiers.length === 1) {
      return { range: [from, to], text: text.replace(/^import\s+/, 'import type ') };
    }
    const [sFrom] = rangeOf(target);
    return { range: [sFrom, sFrom], text: 'type ' };
  }
  return undefined;
}

/**
 * Rewrite of the bare service named as the third argument of `Effect.Effect<A, E, Store>` / `Op<A, E, Store>` into
 * `{ store: Store }`, with the import of `Store` made type-only when no value use is left. Undefined when `ref` is not such a site.
 */
export function serviceDepsFix(
  sourceCode: SourceCode,
  ref: NodeRecord,
  bindings: Bindings,
):
  | { readonly node: NodeRecord; readonly range: readonly [number, number]; readonly text: string }
  | undefined {
  if (!isEffectTypeReference(ref, bindings)) return undefined;
  const requirement = typeArgsOf(ref)[2];
  const name = bareTypeName(requirement);
  const program = rootOf(ref);
  if (requirement === undefined || name === undefined || program === undefined) return undefined;
  if (isTypeParameterName(ref, name) || !topLevelTypeNames(program).has(name)) return undefined;
  const edits: Edit[] = [{ range: rangeOf(requirement), text: `{ ${depKey(name)}: ${name} }` }];
  const importEdit = typeOnlyImportEdit(sourceCode, program, name);
  if (importEdit !== undefined) edits.push(importEdit);
  const spanned = spanningReplacement(sourceCode.text, edits);
  return spanned === undefined ? undefined : { node: requirement, ...spanned };
}

/** Number of type arguments of a type reference. */
export function typeArgCount(ref: NodeRecord): number {
  return typeArgsOf(ref).length;
}

/** Factory map type of `Layer.Layer<Store>` (`{ store: () => Store }`), or undefined for any other layer type. */
export function layerTypeFix(
  ref: NodeRecord,
  plain = false,
): { readonly range: readonly [number, number]; readonly text: string } | undefined {
  const args = typeArgsOf(ref);
  const name = args.length === 1 ? bareTypeName(args[0]) : undefined;
  if (name === undefined) return undefined;
  return {
    range: rangeOf(ref),
    text: plain ? `{ ${depKey(name)}: ${name} }` : `{ ${depKey(name)}: () => ${name} }`,
  };
}
