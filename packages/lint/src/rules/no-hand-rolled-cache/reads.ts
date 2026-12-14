import { descendantNodes, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { listOf } from '../../kit/node-guards.ts';

export interface MemberRead {
  readonly base: string;
  readonly key: string;
  readonly text: string;
}

const CLOCK_FUNCTIONS: ReadonlySet<string> = new Set(['now', 'clock']);

const CLOCK_METHODS: ReadonlySet<string> = new Set(['now', 'getTime']);

function isClockCallee(callee: unknown): boolean {
  if (!isRecord(callee)) return false;
  if (callee['type'] === 'Identifier') return CLOCK_FUNCTIONS.has(String(callee['name']));
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return false;
  const property = callee['property'];
  return isRecord(property) && CLOCK_METHODS.has(String(property['name']));
}

function isBareDate(node: NodeRecord): boolean {
  const callee = node['callee'];
  return isRecord(callee) && callee['name'] === 'Date' && listOf(node['arguments']).length === 0;
}

export function isClockRead(node: NodeRecord): boolean {
  if (node['type'] === 'NewExpression') return isBareDate(node);
  if (node['type'] !== 'CallExpression') return false;
  return listOf(node['arguments']).length === 0 && isClockCallee(node['callee']);
}

function keyOf(member: NodeRecord): { readonly key: string; readonly text: string } | undefined {
  const property = member['property'];
  if (!isRecord(property)) return undefined;
  if (member['computed'] !== true) {
    return property['type'] === 'Identifier'
      ? { key: String(property['name']), text: `.${String(property['name'])}` }
      : undefined;
  }
  if (property['type'] !== 'Literal') return undefined;
  const raw = typeof property['raw'] === 'string' ? property['raw'] : String(property['value']);
  return { key: String(property['value']), text: `[${raw}]` };
}

export function memberRead(node: NodeRecord): MemberRead | undefined {
  if (node['type'] !== 'MemberExpression') return undefined;
  const object = node['object'];
  if (!isRecord(object) || object['type'] !== 'Identifier') return undefined;
  const found = keyOf(node);
  if (found === undefined) return undefined;
  const base = String(object['name']);
  return { base, key: found.key, text: `${base}${found.text}` };
}

function isCallee(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return parent?.['type'] === 'CallExpression' && parent['callee'] === node;
}

export function memberReadsIn(root: NodeRecord): readonly MemberRead[] {
  return [root, ...descendantNodes(root)]
    .filter((node) => !isCallee(node))
    .flatMap((node) => memberRead(node) ?? []);
}

function isInsideNestedFunction(node: NodeRecord, root: NodeRecord): boolean {
  if (node === root) return false;
  for (let current = parentOf(node); current !== undefined; current = parentOf(current)) {
    if (current === root) return isFunctionNode(root);
    if (isFunctionNode(current)) return true;
  }
  return false;
}

export function memberReadsOutsideFunctions(root: NodeRecord): readonly MemberRead[] {
  return [root, ...descendantNodes(root)]
    .filter((node) => !isCallee(node) && !isInsideNestedFunction(node, root))
    .flatMap((node) => memberRead(node) ?? []);
}

export function containsClockRead(root: NodeRecord): boolean {
  return [root, ...descendantNodes(root)].some(isClockRead);
}
