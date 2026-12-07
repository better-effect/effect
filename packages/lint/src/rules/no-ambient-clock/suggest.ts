import type { Context, Fixer, Scope, Variable } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, span } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { accessOfParam } from '../../kit/core-ops.ts';
import { scopeAt } from '../../kit/node-guards.ts';

export type ClockMember = 'now' | 'random';

export type FixBuilder = (fixer: Fixer) => ReturnType<Fixer['replaceText']>[];

export function declaredVariable(scope: Scope | null, name: string): Variable | undefined {
  for (let current = scope; current !== null; current = current.upper) {
    const variable = current.set.get(name);
    if (variable !== undefined && variable.defs.length > 0) return variable;
  }
  return undefined;
}

type Replace = (fixer: Fixer, callText: string) => ReturnType<Fixer['replaceText']>;

function destructuredAccessRewrite(
  param: NodeRecord,
  body: NodeRecord,
  member: ClockMember,
  variable: Variable | undefined,
  replace: Replace,
): FixBuilder | undefined {
  const access = accessOfParam(param, member);
  if (access === undefined || access.name !== member) return undefined;
  const def = variable?.defs.at(0);
  if (variable !== undefined && !(def?.type === 'Parameter' && asRecord(def.node) === body)) {
    return undefined;
  }
  return (fixer) => [replace(fixer, `${member}()`)];
}

function destructuredAddRewrite(
  param: NodeRecord,
  member: ClockMember,
  replace: Replace,
): FixBuilder | undefined {
  const properties = Array.isArray(param['properties']) ? nodesOf(param['properties']) : [];
  if (properties.some((property) => property['type'] === 'RestElement')) return undefined;
  const last = properties.at(-1);
  if (last === undefined) {
    return (fixer) => [
      replace(fixer, `${member}()`),
      fixer.replaceTextRange(span(param), `{ ${member} }`),
    ];
  }
  return (fixer) => [
    replace(fixer, `${member}()`),
    fixer.insertTextAfterRange(span(last), `, ${member}`),
  ];
}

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
  const scope = scopeAt(context.sourceCode, target);
  const replace: Replace = (fixer, callText) =>
    fixer.replaceText(asNode(target), replacement(callText));
  if (param['type'] === 'Identifier') {
    const text = `${String(param['name'])}.${member}()`;
    return (fixer) => [replace(fixer, text)];
  }
  if (param['type'] !== 'ObjectPattern') return undefined;
  const variable = declaredVariable(scope, member);
  if (accessOfParam(param, member) !== undefined) {
    return destructuredAccessRewrite(param, body, member, variable, replace);
  }
  if (variable !== undefined) return undefined;
  return destructuredAddRewrite(param, member, replace);
}
