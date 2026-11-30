import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

const CORE_SOURCE = '@better-effect/core';

/** Local names bound by value imports from `@better-effect/core`, plus same-file constants built by a core call. */
export function coreImportNames(program: Node): ReadonlySet<string> {
  const names = new Set<string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return names;
  for (const statement of body as readonly unknown[]) {
    if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') continue;
    const source = statement['source'];
    if (!isRecord(source) || source['value'] !== CORE_SOURCE) continue;
    if (statement['importKind'] === 'type') continue;
    const specifiers = Array.isArray(statement['specifiers'])
      ? (statement['specifiers'] as readonly unknown[])
      : [];
    for (const specifier of specifiers) {
      if (!isRecord(specifier) || specifier['importKind'] === 'type') continue;
      const local = specifier['local'];
      if (isRecord(local) && typeof local['name'] === 'string') names.add(local['name']);
    }
  }
  addWrapperConstants(body, names);
  return names;
}

/** Top-level constants initialised by a core call (e.g. an airlock wrapper); calling them counts as a core call. */
function addWrapperConstants(body: readonly unknown[], names: Set<string>): void {
  let grew = true;
  while (grew) {
    grew = false;
    for (const statement of body) {
      if (!isRecord(statement)) continue;
      const declaration =
        statement['type'] === 'ExportNamedDeclaration' ? statement['declaration'] : statement;
      if (!isRecord(declaration) || declaration['type'] !== 'VariableDeclaration') continue;
      const declarators = Array.isArray(declaration['declarations'])
        ? (declaration['declarations'] as readonly unknown[])
        : [];
      for (const declarator of declarators) {
        if (!isRecord(declarator)) continue;
        const id = declarator['id'];
        if (!isRecord(id) || id['type'] !== 'Identifier') continue;
        const name = String(id['name']);
        if (!names.has(name) && isCoreCall(declarator['init'], names)) {
          names.add(name);
          grew = true;
        }
      }
    }
  }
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
