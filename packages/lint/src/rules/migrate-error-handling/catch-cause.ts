import type { SourceCode } from '@oxlint/plugins';
import { identifierName, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { contextAccessOf, enclosingFunction, localNameOf } from '../../kit/core-ops.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { indentBefore } from '../../kit/text.ts';
import { withOpName } from '../../kit/op-naming.ts';
import { freshOutcome, guardOf, parseCatch, squashEdits } from './catch-cause-handler.ts';
import { queryOf } from './catch-cause-nodes.ts';
import type { Bindings } from './catch-cause-nodes.ts';
import { settleStatements } from './catch-cause-settle.ts';
import type { CatchEnv, ContextNames, InlineSite } from './catch-cause-settle.ts';

export { OUTCOME_BASE } from './catch-cause-handler.ts';
export { queryOf, returnQueryOf } from './catch-cause-nodes.ts';

/** Result of planning a `catchCause` / `catchAllCause` rewrite. */
export type CausePlan =
  | { readonly kind: 'fallback' }
  | { readonly kind: 'fix'; readonly range: readonly [number, number]; readonly text: string };

/** The names of an op context that is written together with the body (`{ use, fail }`). */
const DEFAULT_NAMES: ContextNames = Object.freeze({ use: 'use', fail: 'fail' });

/** The `return` statement that holds `await <use>(<call>)`, when `use` is the call's own wrapper callee. */
function returnedUseOf(call: NodeRecord, useName: string): NodeRecord | undefined {
  const callParent = parentOf(call);
  if (
    callParent?.['type'] !== 'CallExpression' ||
    identifierName(callParent['callee']) !== useName
  ) {
    return undefined;
  }
  const awaited = parentOf(callParent);
  if (awaited?.['type'] !== 'AwaitExpression') return undefined;
  const returnStatement = parentOf(awaited);
  return returnStatement?.['type'] === 'ReturnStatement' ? returnStatement : undefined;
}

/**
 * The op body that returns `await <use>(<call>)` and destructures `use` from its context under any local name
 * (`{ use: step }`, a name another rule renamed), with the names the rewritten body must call.
 */
function inlineSiteOf(call: NodeRecord): InlineSite | undefined {
  const fn = enclosingFunction(call);
  const params = fn?.['params'];
  const param = Array.isArray(params) ? (params[0] as NodeRecord | undefined) : undefined;
  if (fn === undefined || param?.['type'] !== 'ObjectPattern') return undefined;
  if (contextAccessOf(fn, 'use') === undefined) return undefined;
  const names = { use: localNameOf(fn, 'use'), fail: localNameOf(fn, 'fail') };
  const statement = returnedUseOf(call, names.use);
  return statement === undefined
    ? undefined
    : { statement, names, hasFail: contextAccessOf(fn, 'fail') !== undefined };
}

/** The `op<{ errors; deps }>` type arguments for the classes the handler fails with. */
function opSpec(errors: readonly string[], operand: NodeRecord): string {
  if (errors.length === 0) return '';
  const operandQuery = queryOf(operand);
  const deps = operandQuery === undefined ? '' : `; deps: Deps<${operandQuery}>`;
  return `<{ errors: ${errors.join(' | ')}${deps} }>`;
}

const FALLBACK: CausePlan = Object.freeze({ kind: 'fallback' });

/**
 * Renders the settle body with the context names `names`. With an inline `site` the statements replace its `return`;
 * undefined when the body needs `fail` and the site's context has none (the caller then writes an op of its own).
 */
function renderCatch(
  env: CatchEnv,
  names: ContextNames,
  site: InlineSite | undefined,
): CausePlan | undefined {
  const { sourceCode, call, parsed } = env;
  const { joined, errors, usesFail } = settleStatements(env, names, site);
  if (site !== undefined) {
    return usesFail && !site.hasFail
      ? undefined
      : { kind: 'fix', range: rangeOf(site.statement), text: joined };
  }
  const indent = indentBefore(sourceCode, call);
  const context = usesFail ? '{ use, fail }' : '{ use }';
  return {
    kind: 'fix',
    range: rangeOf(call),
    text: withOpName(
      `${emittedName(sourceCode, 'op')}${opSpec(errors, parsed.operand)}()(async (${context}) => {\n${joined}\n${indent}})`,
      env.opName,
    ),
  };
}

/**
 * Plans the settle body for `Effect.catchCause(op, (cause) => ...)` / `Effect.catchAllCause(...)`. The handler may only
 * use its parameter in `Cause.squash(cause)` and in a leading interrupt guard; other uses are a fallback. The body
 * replaces the returned `use(...)` of an op body when it can (calling the context members by the local names that
 * body binds, `{ use: step }` included), otherwise it is wrapped as an op that destructures `{ use, fail }` itself.
 */
export function planCatchCause(
  sourceCode: SourceCode,
  bindings: Bindings,
  call: NodeRecord,
  opName: string,
): CausePlan {
  const parsed = parseCatch(sourceCode, call);
  if (parsed === undefined) return FALLBACK;
  const guard = guardOf(
    (parsed.body['type'] === 'BlockStatement'
      ? (parsed.body['body'] as readonly NodeRecord[])
      : []
    )[0],
    parsed.cause,
    bindings,
  );
  const outcome = freshOutcome(sourceCode, call, parsed);
  const squash = squashEdits(parsed, guard, bindings, outcome);
  if (squash === undefined) return FALLBACK;
  const env: CatchEnv = { sourceCode, bindings, call, parsed, guard, outcome, squash, opName };
  const site = inlineSiteOf(call);
  const inline = site === undefined ? undefined : renderCatch(env, site.names, site);
  return inline ?? renderCatch(env, DEFAULT_NAMES, undefined) ?? FALLBACK;
}
