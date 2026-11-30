import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

const CORE_SOURCE = '@better-effect/core';

function arrayOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? (value as readonly unknown[]) : [];
}

function valueSpecifierNames(statement: NodeRecord): readonly string[] {
  const source = statement['source'];
  if (statement['type'] !== 'ImportDeclaration') return [];
  if (!isRecord(source) || source['value'] !== CORE_SOURCE) return [];
  if (statement['importKind'] === 'type') return [];
  const found: string[] = [];
  for (const specifier of arrayOf(statement['specifiers'])) {
    if (!isRecord(specifier) || specifier['importKind'] === 'type') continue;
    const local = specifier['local'];
    if (isRecord(local) && typeof local['name'] === 'string') found.push(local['name']);
  }
  return found;
}

/** Local names bound by value imports from `@better-effect/core`, plus same-file constants built by a core call. */
export function coreImportNames(program: Node): ReadonlySet<string> {
  const names = new Set<string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return names;
  for (const statement of body as readonly unknown[]) {
    if (!isRecord(statement)) continue;
    for (const name of valueSpecifierNames(statement)) names.add(name);
  }
  addWrapperConstants(body, names);
  return names;
}

function variableDeclarators(statement: unknown): readonly unknown[] {
  if (!isRecord(statement)) return [];
  const declaration =
    statement['type'] === 'ExportNamedDeclaration' ? statement['declaration'] : statement;
  if (!isRecord(declaration) || declaration['type'] !== 'VariableDeclaration') return [];
  return arrayOf(declaration['declarations']);
}

/** Adds the declarator's name when it is a not-yet-known core-call constant; true when it grew the set. */
function addIfWrapper(declarator: unknown, names: Set<string>): boolean {
  if (!isRecord(declarator)) return false;
  const id = declarator['id'];
  if (!isRecord(id) || id['type'] !== 'Identifier') return false;
  const name = String(id['name']);
  if (names.has(name) || !isCoreCall(declarator['init'], names)) return false;
  names.add(name);
  return true;
}

/** One pass over the top-level constants; true when it added a name. */
function wrapperPass(body: readonly unknown[], names: Set<string>): boolean {
  let grew = false;
  for (const statement of body) {
    for (const declarator of variableDeclarators(statement)) {
      if (addIfWrapper(declarator, names)) grew = true;
    }
  }
  return grew;
}

/** Top-level constants initialised by a core call (e.g. an airlock wrapper); calling them counts as a core call. */
function addWrapperConstants(body: readonly unknown[], names: Set<string>): void {
  while (wrapperPass(body, names)) continue;
}

/** True for a call whose innermost callee is an identifier (or a member of one) imported from the core package. */
function isCoreCall(node: unknown, names: ReadonlySet<string>): boolean {
  let current: unknown = node;
  if (!isRecord(current) || current['type'] !== 'CallExpression') return false;
  while (isRecord(current)) {
    if (current['type'] === 'CallExpression') current = current['callee'];
    else if (current['type'] === 'MemberExpression') current = current['object'];
    else if (current['type'] === 'TSNonNullExpression' || current['type'] === 'TSAsExpression') {
      current = current['expression'];
    } else break;
  }
  return (
    isRecord(current) && current['type'] === 'Identifier' && names.has(String(current['name']))
  );
}

function returnsCoreCall(node: NodeRecord, names: ReadonlySet<string>): boolean {
  if (node['type'] === 'ReturnStatement') return isCoreCall(node['argument'], names);
  for (const child of childNodes(node)) {
    const type = child['type'];
    if (
      type === 'ArrowFunctionExpression' ||
      type === 'FunctionExpression' ||
      type === 'FunctionDeclaration' ||
      type === 'ClassDeclaration' ||
      type === 'ClassExpression'
    ) {
      continue;
    }
    if (returnsCoreCall(child, names)) return true;
  }
  return false;
}

/** True when the function's expression body, or a return of its block body, is a call of a core import. */
export function returnsCoreOp(fn: NodeRecord, names: ReadonlySet<string>): boolean {
  const body = fn['body'];
  if (!isRecord(body)) return false;
  return body['type'] === 'BlockStatement' ? returnsCoreCall(body, names) : isCoreCall(body, names);
}
