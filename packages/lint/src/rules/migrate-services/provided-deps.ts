import { asNode, boundNameOf, identifierName, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { descendantsOf, enclosingFunction } from './edits.ts';
import { listOf } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

type Hinted = ReadonlySet<string>;

function rootOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

function isProvideDeps(node: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(node);
  const callee = parent?.['callee'];
  if (parent?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return false;
  const used = resolveEffectMember(asNode(callee), bindings);
  const args = listOf(parent['arguments']);
  return used?.module === 'Effect' && used.member === 'provide' && args[1] === node;
}

function nameIsProvided(
  program: NodeRecord,
  name: string,
  bindings: Bindings,
  hinted: Hinted,
): boolean {
  if (hinted.has(name)) return true;
  return descendantsOf(program).some((node) => {
    if (identifierName(node) !== name) return false;
    const parent = parentOf(node);
    if (parent === undefined) return false;
    if (isProvideDeps(node, bindings)) return true;
    return parent['type'] === 'CallExpression' && parent['callee'] === node
      ? isProvideDeps(parent, bindings)
      : false;
  });
}

function returnsValue(fn: NodeRecord, value: NodeRecord): boolean {
  if (fn['body'] === value) return true;
  return descendantsOf(fn).some(
    (node) =>
      node['type'] === 'ReturnStatement' &&
      node['argument'] === value &&
      enclosingFunction(node) === fn,
  );
}

export function layerValueIsDeps(layer: NodeRecord, bindings: Bindings, hinted: Hinted): boolean {
  const program = rootOf(layer);
  if (program === undefined) return false;
  if (isProvideDeps(layer, bindings)) return true;
  const parent = parentOf(layer);
  if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === layer) {
    const name = identifierName(parent['id']);
    return name !== undefined && nameIsProvided(program, name, bindings, hinted);
  }
  const fn = enclosingFunction(layer);
  const name = fn !== undefined && returnsValue(fn, layer) ? boundNameOf(fn) : undefined;
  return name !== undefined && nameIsProvided(program, name, bindings, hinted);
}

export function layerTypeIsDeps(ref: NodeRecord, bindings: Bindings, hinted: Hinted): boolean {
  const program = rootOf(ref);
  const annotation = parentOf(ref);
  const owner = annotation === undefined ? undefined : parentOf(annotation);
  if (program === undefined || owner === undefined) return false;
  const returned = isRecord(owner['returnType']) && owner['returnType']['typeAnnotation'] === ref;
  const name = returned ? boundNameOf(owner) : annotatedConstName(owner);
  return name !== undefined && nameIsProvided(program, name, bindings, hinted);
}

function annotatedConstName(owner: NodeRecord): string | undefined {
  const declarator = parentOf(owner);
  const name = owner['type'] === 'Identifier' ? identifierName(owner) : undefined;
  return declarator?.['type'] === 'VariableDeclarator' && declarator['id'] === owner
    ? name
    : undefined;
}
