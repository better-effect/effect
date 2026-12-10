import type { SourceCode } from '@oxlint/plugins';
import { identifierName, isRecord, parentOf, rangeOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { contextAccessOf, enclosingFunction, localNameOf } from '../../kit/core-ops.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { listOf } from '../../kit/node-guards.ts';
import { indentBefore } from '../../kit/text.ts';
import { withOpName } from '../../kit/op-naming.ts';
import { freshOutcome, guardOf, parseCatch, squashEdits } from './catch-cause-handler.ts';
import { queryOf } from './catch-cause-nodes.ts';
import type { Bindings } from './catch-cause-nodes.ts';
import { settleStatements } from './catch-cause-settle.ts';
import type { CatchEnv, ContextNames, InlineSite } from './catch-cause-settle.ts';

export { OUTCOME_BASE } from './catch-cause-handler.ts';
export { queryOf, returnQueryOf } from './catch-cause-nodes.ts';

export type CausePlan =
  | { readonly kind: 'fallback' }
  | { readonly kind: 'fix'; readonly range: readonly [number, number]; readonly text: string };

const DEFAULT_NAMES: ContextNames = Object.freeze({ use: 'use', fail: 'fail' });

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

function inlineSiteOf(call: NodeRecord): InlineSite | undefined {
  const fn = enclosingFunction(call);
  const params = fn?.['params'];
  const first = listOf(params)[0];
  const param = isRecord(first) ? first : undefined;
  if (fn === undefined || param?.['type'] !== 'ObjectPattern') return undefined;
  if (contextAccessOf(fn, 'use') === undefined) return undefined;
  const names = { use: localNameOf(fn, 'use'), fail: localNameOf(fn, 'fail') };
  const statement = returnedUseOf(call, names.use);
  return statement === undefined
    ? undefined
    : { statement, names, hasFail: contextAccessOf(fn, 'fail') !== undefined };
}

function opSpec(errors: readonly string[], operand: NodeRecord): string {
  if (errors.length === 0) return '';
  const operandQuery = queryOf(operand);
  const deps = operandQuery === undefined ? '' : `; deps: Deps<${operandQuery}>`;
  return `<{ errors: ${errors.join(' | ')}${deps} }>`;
}

const FALLBACK: CausePlan = Object.freeze({ kind: 'fallback' });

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

export function planCatchCause(
  sourceCode: SourceCode,
  bindings: Bindings,
  call: NodeRecord,
  opName: string,
): CausePlan {
  const parsed = parseCatch(sourceCode, call);
  if (parsed === undefined) return FALLBACK;
  const guard = guardOf(
    (parsed.body['type'] === 'BlockStatement' ? nodesOf(parsed.body['body']) : [])[0],
    parsed.cause,
    bindings,
  );
  const outcome = freshOutcome(sourceCode, call, parsed);
  const squash = squashEdits(parsed, guard, bindings, outcome, emittedName(sourceCode, 'causeOf'));
  if (squash === undefined) return FALLBACK;
  const env: CatchEnv = { sourceCode, bindings, call, parsed, guard, outcome, squash, opName };
  const site = inlineSiteOf(call);
  const inline = site === undefined ? undefined : renderCatch(env, site.names, site);
  return inline ?? renderCatch(env, DEFAULT_NAMES, undefined) ?? FALLBACK;
}
