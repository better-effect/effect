import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { contextAccessOf, coreNames, enclosingFunction, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import {
  bodyYieldsFail,
  endsWithReturnedFail,
  narrowsCaught,
} from './no-catch-all-in-op/handler.ts';
import { narrowByName } from './no-catch-all-in-op/suggest.ts';
import { messagesOf } from '../catalogue.ts';

/** The `catch` member name of `<expr>.catch(...)` with exactly one argument, or undefined. */
function catchProperty(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return undefined;
  const property = callee['property'];
  if (callee['computed'] === true || !isRecord(property) || property['name'] !== 'catch') {
    return undefined;
  }
  return Array.isArray(call['arguments']) && call['arguments'].length === 1 ? property : undefined;
}

/** The function-expression callback passed to a one-argument call, or undefined. */
function catchCallback(call: NodeRecord): NodeRecord | undefined {
  const args: unknown = call['arguments'];
  const callback: unknown = Array.isArray(args) ? args[0] : undefined;
  if (!isRecord(callback)) return undefined;
  const isFunction =
    callback['type'] === 'ArrowFunctionExpression' || callback['type'] === 'FunctionExpression';
  return isFunction ? callback : undefined;
}

/** The `fail` access of the op body that directly encloses `node`, or undefined. */
function failAccessAt(node: NodeRecord, names: CoreNames): ReturnType<typeof contextAccessOf> {
  const body = opBodyAt(node, names);
  return body === undefined || enclosingFunction(node) !== body
    ? undefined
    : contextAccessOf(body, 'fail');
}

function nameOfParam(param: unknown): string | undefined {
  return isRecord(param) && param['type'] === 'Identifier' ? String(param['name']) : undefined;
}

/** True when the rule reports the `catch` clause: it turns every caught error into `return fail(...)`. */
export function reportedCatchClause(clause: NodeRecord, names: CoreNames): boolean {
  const access = failAccessAt(clause, names);
  if (access === undefined || !endsWithReturnedFail(clause['body'], access)) return false;
  return !narrowsCaught(clause['body'], nameOfParam(clause['param']));
}

/** True when the rule reports the `.catch(callback)` call: the callback turns every error into `fail(...)`. */
export function reportedCatchCall(call: NodeRecord, names: CoreNames): boolean {
  const callback = catchCallback(call);
  if (catchProperty(call) === undefined || callback === undefined) return false;
  const access = failAccessAt(call, names);
  if (access === undefined || !bodyYieldsFail(callback['body'], access)) return false;
  const params = callback['params'];
  const first: unknown = Array.isArray(params) ? params[0] : undefined;
  return !narrowsCaught(callback['body'], nameOfParam(first));
}

/** Reports a catch inside an op body that turns every caught error into `return fail(...)`; suggests narrowing by `name`. */
export const noCatchAllInOpRule: YagniRule = defineYagniRule({
  name: 'no-catch-all-in-op',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [],
    docs: { description: 'Report a catch-all that turns defects into typed failures in an op.' },
    messages: messagesOf('no-catch-all-in-op'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();

    return {
      Program(program: Node): void {
        names = coreNames(program);
      },
      CatchClause(node: Node): void {
        const clause = asRecord(node);
        if (!reportedCatchClause(clause, names)) return;
        const param = clause['param'] === null ? undefined : clause['param'];
        const suggestion = narrowByName(context.sourceCode, {
          block: clause['body'],
          param,
          ...(param === undefined ? { keyword: rangeOf(clause)[0] } : {}),
        });
        context.report({
          node,
          messageId: 'catchAllToFailure',
          ...(suggestion === undefined ? {} : { suggest: [suggestion] }),
        });
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const property = catchProperty(call);
        const callback = catchCallback(call);
        if (property === undefined || callback === undefined || !reportedCatchCall(call, names)) {
          return;
        }
        const params = callback['params'];
        const first: unknown = Array.isArray(params) ? params[0] : undefined;
        const suggestion =
          first === undefined
            ? undefined
            : narrowByName(context.sourceCode, { block: callback['body'], param: first });
        context.report({
          node: asNode(property),
          messageId: 'catchAllToFailure',
          ...(suggestion === undefined ? {} : { suggest: [suggestion] }),
        });
      },
    };
  },
});
