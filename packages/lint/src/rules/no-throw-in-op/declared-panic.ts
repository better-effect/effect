import type { Context, Node } from '@oxlint/plugins';
import { firstOf, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import {
  importedNames,
  importedNamespaces,
  visibleBeCallee,
} from '../../kit/better-effect-imports.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { isImportedOpBody } from '../../kit/core-callee.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { childOf } from '../../kit/node-guards.ts';
import { declaresFailure } from '../../kit/op-spec.ts';
import { nearestFunction } from './nearest-function.ts';

const PANIC_PACKAGES: readonly string[] = Object.freeze(['core', 'kernel']);

export interface PanicImports {
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
}

export interface DeclaredPanic {
  readonly callee: NodeRecord;
  readonly fn: NodeRecord;
  readonly beforeFail: string | undefined;
}

export function panicImports(program: Node): PanicImports {
  return {
    names: importedNames(program, PANIC_PACKAGES),
    namespaces: importedNamespaces(program, PANIC_PACKAGES),
  };
}

function panickedClass(call: NodeRecord): NodeRecord | undefined {
  const failure = firstOf(call['arguments']);
  if (!isRecord(failure) || failure['type'] !== 'NewExpression') return undefined;
  const failureClass = childOf(failure, 'callee');
  return failureClass?.['type'] === 'Identifier' ? failureClass : undefined;
}

function textBeforeFail(call: NodeRecord, callee: NodeRecord, fn: NodeRecord): string | undefined {
  const parent = parentOf(call);
  if (parent === undefined) return undefined;
  if (parent['type'] === 'ExpressionStatement') {
    return rangeOf(parent)[0] === rangeOf(callee)[0] ? 'return ' : undefined;
  }
  return parent['type'] === 'ReturnStatement' || parent === fn ? '' : undefined;
}

export function declaredPanic(
  context: Context,
  call: NodeRecord,
  names: CoreNames,
  panics: PanicImports,
): DeclaredPanic | undefined {
  const callee = childOf(call, 'callee');
  if (callee === undefined) return undefined;
  const reached = visibleBeCallee(context, callee, panics.names, panics.namespaces);
  if (reached?.name !== 'panic') return undefined;
  const failureClass = panickedClass(call);
  const fn = nearestFunction(call);
  if (failureClass === undefined || fn === undefined) return undefined;
  if (!isImportedOpBody(context.sourceCode, fn, names)) return undefined;
  if (!declaresFailure(context, fn, failureClass)) return undefined;
  return { callee, fn, beforeFail: textBeforeFail(call, callee, fn) };
}
