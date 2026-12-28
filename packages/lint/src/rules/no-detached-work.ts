import type { Context, Node, Variable } from '@oxlint/plugins';
import { asRecord, identifierName, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { floatingOwnedCall, isImportedOpBuild } from '../kit/core-callee.ts';
import { createCoreImports, isFunctionNode } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames, scopeOf, variableNamed } from '../kit/imports.ts';
import { isErased } from '../kit/platform-globals.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFERRING_CALLS: ReadonlySet<string> = new Set([
  'queueMicrotask',
  'setTimeout',
  'setInterval',
  'setImmediate',
]);

const TIMER_MODULES: ReadonlySet<string> = new Set(['node:timers', 'timers']);

const isAmbient = (declaration: unknown): boolean =>
  isRecord(declaration) &&
  (declaration['declare'] === true || parentOf(declaration)?.['declare'] === true);

const bindsValue = (variable: Variable): boolean => !variable.defs.every(isErased);

function isPlatformTimer(context: Context, callee: NodeRecord): boolean {
  const name = identifierName(callee);
  if (name === undefined || !DEFERRING_CALLS.has(name)) return false;
  const definition = variableNamed(scopeOf(context, callee), name, bindsValue)?.defs.find(
    (candidate) => !isErased(candidate),
  );
  if (definition === undefined) return true;
  if (definition.type !== 'ImportBinding') return isAmbient(definition.node);
  const source = importedNames(context.sourceCode.ast).get(name)?.source;
  return source !== undefined && TIMER_MODULES.has(source);
}

export const noDetachedWorkRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-detached-work',
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description:
          'Report `void run(...)` and timer callbacks that start ops, which nobody waits for.',
      },
      messages: messagesOf('no-detached-work'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const core = createCoreImports(context);

      const isDeferredCallback = (fn: NodeRecord): boolean => {
        const owner = parentOf(fn);
        const callee = owner?.['callee'];
        const args = owner?.['arguments'];
        return (
          owner?.['type'] === 'CallExpression' &&
          Array.isArray(args) &&
          args[0] === fn &&
          isRecord(callee) &&
          isPlatformTimer(context, callee)
        );
      };

      const inDeferredCallback = (call: NodeRecord): boolean => {
        let current = parentOf(call);
        while (current !== undefined) {
          if (isFunctionNode(current) && isDeferredCallback(current)) return true;
          current = parentOf(current);
        }
        return false;
      };

      const isRunOrContextUse = (call: NodeRecord): boolean =>
        core.isImported(call['callee'], 'run') ||
        floatingOwnedCall(context.sourceCode, call, core.names()) === 'use';

      const isDetached = (call: NodeRecord): boolean => {
        const parent = parentOf(call);
        if (isRunOrContextUse(call)) {
          const voided = parent?.['type'] === 'UnaryExpression' && parent['operator'] === 'void';
          return voided || inDeferredCallback(call);
        }
        if (!isImportedOpBuild(context.sourceCode, call, core.names())) return false;
        if (!inDeferredCallback(call)) return false;
        return !(parent?.['type'] === 'CallExpression' && isRunOrContextUse(parent));
      };

      return {
        Program(program: Node): void {
          core.read(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          if (isDetached(call)) context.report({ node, messageId: 'detachedWork' });
        },
      };
    },
  }),
);
