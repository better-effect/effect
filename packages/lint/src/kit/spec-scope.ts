import { childNodes, isRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { declaredBy } from './effect-bindings.ts';

/**
 * Scope checks for the names an op spec reads with `typeof` (T-1389, T-1395). An op spec is written where the
 * migrated expression stands, so a name declared inside that expression (a callback parameter, a local of the
 * generator body, a block local that shadows an import) is out of scope at the spec and must never be written there.
 */

/** Root name of every `typeof <path>` in a type text. */
const TYPEOF_ROOT = /typeof ([A-Za-z_$][\w$]*)/g;

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

/** Root names a type text reads with `typeof` (`svc` of `ReturnType<typeof svc.load>`), in order of appearance. */
export function typeofRoots(type: string): readonly string[] {
  return [...type.matchAll(TYPEOF_ROOT)].map(([, root]) => root ?? '');
}

/** True when `node` or any node inside it declares `name` (a parameter, a local, a hoisted `var`, a catch binding). */
export function declaresWithin(node: NodeRecord, name: string): boolean {
  return (
    declaredBy(node).has(name) || childNodes(node).some((child) => declaresWithin(child, name))
  );
}

const NONE: ReadonlySet<string> = new Set();

/**
 * `type` when every name it reads with `typeof` is declared nowhere inside `site`, undefined otherwise. `site` is the
 * outermost node between the query and the op spec (the generator body, a callback, the queried node itself): what it
 * declares is out of scope where the spec is written, and anything else visible inside it is visible there too.
 * `hoisted` names are declared inside `site` but moved to module level by a later rewrite, so they stay in scope.
 */
export function inScopeAt(
  type: string | undefined,
  site: NodeRecord,
  hoisted: ReadonlySet<string> = NONE,
): string | undefined {
  if (type === undefined) return undefined;
  const local = (root: string): boolean => !hoisted.has(root) && declaresWithin(site, root);
  return typeofRoots(type).some(local) ? undefined : type;
}

/** True when the module declares or imports `name` at its top level. */
function programBinds(program: NodeRecord, name: string): boolean {
  if (declaredBy(program).has(name)) return true;
  return (program['body'] as readonly NodeRecord[]).some(
    (statement) =>
      statement['type'] === 'ImportDeclaration' &&
      (statement['specifiers'] as readonly NodeRecord[]).some((specifier) => {
        const local = specifier['local'];
        return isRecord(local) && local['name'] === name;
      }),
  );
}

/** The scopes from `from` up to the program, without it; undefined when the parents do not lead to a program. */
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

/** True when `scope` binds `name`: a function anywhere inside it (a hoisted `var` too), any other scope directly. */
function bindsLocally(scope: NodeRecord, name: string): boolean {
  return FUNCTION_TYPES.has(String(scope['type']))
    ? declaresWithin(scope, name)
    : declaredBy(scope).has(name);
}

/**
 * True when `name`, read where `from` stands, is a top-level declaration or import of the module: no function around
 * `from` declares it anywhere inside, and no block, loop or catch clause between `from` and the program does. Such a
 * name is in scope at any op spec of the module. False when the parents do not lead to the program (the repair
 * stage's view of a `use` argument has no parent links), so an unproven name is never written.
 */
export function isModuleName(from: NodeRecord, name: string): boolean {
  const found = scopesUpToProgram(from);
  if (found === undefined || found.scopes.some((scope) => bindsLocally(scope, name))) return false;
  return programBinds(found.program, name);
}
