import type { Context, Fixer, Scope, Variable } from '@oxlint/plugins';
import { asNode, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { accessOfParam } from '../../kit/core-ops.ts';

/** Context member a rewrite reads. */
export type ClockMember = 'now' | 'random';

/** One suggestion: the fix builder, or undefined when no safe rewrite exists. */
export type FixBuilder = (fixer: Fixer) => ReturnType<Fixer['replaceText']>[];

/** Scope chain lookup of a declared (not implicit global) variable. */
export function declaredVariable(scope: Scope | null, name: string): Variable | undefined {
  for (let current = scope; current !== null; current = current.upper) {
    const variable = current.set.get(name);
    if (variable !== undefined && variable.defs.length > 0) return variable;
  }
  return undefined;
}

/** Builds the rewrite of `target` (replaced by `replacement(callText)`) that reads `member` from the op context. */
export function contextRewrite(
  context: Context,
  target: NodeRecord,
  body: NodeRecord,
  member: ClockMember,
  replacement: (callText: string) => string,
): FixBuilder | undefined {
  const params = body['params'];
  const param: unknown = Array.isArray(params) ? params[0] : undefined;
  if (!isRecord(param)) return undefined;
  const scope = context.sourceCode.getScope(
    asNode(target) as Parameters<Context['sourceCode']['getScope']>[0],
  );
  const replace = (fixer: Fixer, callText: string): ReturnType<Fixer['replaceText']> =>
    fixer.replaceText(asNode(target), replacement(callText));
  if (param['type'] === 'Identifier') {
    const text = `${String(param['name'])}.${member}()`;
    return (fixer) => [replace(fixer, text)];
  }
  if (param['type'] !== 'ObjectPattern') return undefined;
  const properties = Array.isArray(param['properties'])
    ? (param['properties'] as readonly NodeRecord[])
    : [];
  const access = accessOfParam(param, member);
  const variable = declaredVariable(scope, member);
  if (access !== undefined) {
    if (access.name !== member) return undefined;
    const def = variable?.defs[0] as
      | { readonly type?: unknown; readonly node?: unknown }
      | undefined;
    if (variable !== undefined && !(def?.type === 'Parameter' && def.node === body))
      return undefined;
    return (fixer) => [replace(fixer, `${member}()`)];
  }
  if (variable !== undefined) return undefined;
  const last = properties.at(-1);
  if (last !== undefined && last['type'] === 'RestElement') return undefined;
  if (properties.some((property) => property['type'] === 'RestElement')) return undefined;
  if (last === undefined) {
    return (fixer) => [
      replace(fixer, `${member}()`),
      fixer.replaceTextRange(rangeOf(param) as [number, number], `{ ${member} }`),
    ];
  }
  return (fixer) => [
    replace(fixer, `${member}()`),
    fixer.insertTextAfterRange(rangeOf(last) as [number, number], `, ${member}`),
  ];
}
