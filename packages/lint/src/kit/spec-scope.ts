import { childNodes, isRecord, nodesOf, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { declaredBy } from './effect-bindings.ts';

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

export function typeofRoots(type: string): readonly string[] {
  return [...type.matchAll(/typeof ([A-Za-z_$][\w$]*)/g)].map(([, root]) => root ?? '');
}

export function declaresWithin(node: NodeRecord, name: string): boolean {
  return (
    declaredBy(node).has(name) || childNodes(node).some((child) => declaresWithin(child, name))
  );
}

const NONE: ReadonlySet<string> = new Set();

export function inScopeAt(
  type: string | undefined,
  site: NodeRecord,
  hoisted: ReadonlySet<string> = NONE,
): string | undefined {
  if (type === undefined) return undefined;
  const local = (root: string): boolean => !hoisted.has(root) && declaresWithin(site, root);
  return typeofRoots(type).some(local) ? undefined : type;
}

function programBinds(program: NodeRecord, name: string): boolean {
  if (declaredBy(program).has(name)) return true;
  return nodesOf(program['body']).some(
    (statement) =>
      statement['type'] === 'ImportDeclaration' &&
      nodesOf(statement['specifiers']).some((specifier) => {
        const local = specifier['local'];
        return isRecord(local) && local['name'] === name;
      }),
  );
}

function scopesUpToProgram(
  from: NodeRecord,
): { readonly scopes: readonly NodeRecord[]; readonly program: NodeRecord } | undefined {
  const scopes: NodeRecord[] = [];
  for (let at: NodeRecord | undefined = from; at !== undefined; at = parentOf(at)) {
    if (at['type'] === 'Program') return { scopes, program: at };
    scopes.push(at);
  }
  return undefined;
}

function bindsLocally(scope: NodeRecord, name: string): boolean {
  return FUNCTION_TYPES.has(String(scope['type']))
    ? declaresWithin(scope, name)
    : declaredBy(scope).has(name);
}

export function isModuleName(from: NodeRecord, name: string): boolean {
  const found = scopesUpToProgram(from);
  if (found === undefined || found.scopes.some((scope) => bindsLocally(scope, name))) return false;
  return programBinds(found.program, name);
}
