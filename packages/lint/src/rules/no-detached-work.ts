import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { createCoreImports, isFunctionNode, isOpBuild, opContextAt } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** Globals whose callback runs later, outside any scope. */
export const DEFERRING_CALLS: ReadonlySet<string> = new Set([
  'queueMicrotask',
  'setTimeout',
  'setInterval',
  'setImmediate',
]);

/** Reports work started outside a structured scope: `void run(...)` and timer callbacks that start ops. */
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

      const isContextUse = (call: NodeRecord): boolean => {
        const access = opContextAt(call, core.names());
        const callee = call['callee'];
        return (
          access !== undefined &&
          isRecord(callee) &&
          context.sourceCode.getText(asNode(callee)) === access.text
        );
      };

      /** True when the function is the first argument of a deferring global such as `setTimeout`. */
      const isDeferredCallback = (fn: NodeRecord): boolean => {
        const owner = parentOf(fn);
        const callee = owner?.['callee'];
        const args = owner?.['arguments'];
        return (
          owner?.['type'] === 'CallExpression' &&
          isRecord(callee) &&
          callee['type'] === 'Identifier' &&
          DEFERRING_CALLS.has(String(callee['name'])) &&
          Array.isArray(args) &&
          args[0] === fn
        );
      };

      /** True when an ancestor function is the callback argument of a deferring global. */
      const inDeferredCallback = (call: NodeRecord): boolean => {
        let current = parentOf(call);
        while (current !== undefined) {
          if (isFunctionNode(current) && isDeferredCallback(current)) return true;
          current = parentOf(current);
        }
        return false;
      };

      const isRunOrContextUse = (call: NodeRecord): boolean =>
        core.isImported(call['callee'], 'run') || isContextUse(call);

      /** The call starts an op that nobody waits for: voided or deferred, or an op build in a deferred callback. */
      const isDetached = (call: NodeRecord): boolean => {
        const parent = parentOf(call);
        if (isRunOrContextUse(call)) {
          const voided = parent?.['type'] === 'UnaryExpression' && parent['operator'] === 'void';
          return voided || inDeferredCallback(call);
        }
        if (!isOpBuild(call, core.names()) || !inDeferredCallback(call)) return false;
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
