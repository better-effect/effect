import type { Context, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  coreMemberOf,
  coreNames,
  coreNamespaces,
  isFunctionNode,
  isOpBuild,
  opContextAt,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolvesToImport } from '../kit/imports.ts';

/** Globals whose callback runs later, outside any scope. */
export const DEFERRING_CALLS: ReadonlySet<string> = new Set([
  'queueMicrotask',
  'setTimeout',
  'setInterval',
  'setImmediate',
]);

/** Reports work started outside a structured scope: `void run(...)` and timer callbacks that start ops. */
export const noDetachedWorkRule: YagniRule = defineYagniRule({
  name: 'no-detached-work',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description:
        'Report `void run(...)` and timer callbacks that start ops, which nobody waits for.',
    },
    messages: {
      detachedWork:
        'Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it. Fix: Use `s.spawn` inside a scope.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    const isCoreRun = (call: NodeRecord): boolean => {
      const callee = call['callee'];
      if (!isRecord(callee) || coreMemberOf(callee, names, namespaces) !== 'run') return false;
      const root = callee['type'] === 'Identifier' ? callee : callee['object'];
      return isRecord(root) && resolvesToImport(scopeOf(root), String(root['name']));
    };

    const isContextUse = (call: NodeRecord): boolean => {
      const access = opContextAt(call, names);
      const callee = call['callee'];
      return (
        access !== undefined &&
        isRecord(callee) &&
        context.sourceCode.getText(asNode(callee)) === access.text
      );
    };

    /** True when an ancestor function is the callback argument of a deferring global. */
    const inDeferredCallback = (call: NodeRecord): boolean => {
      let current = parentOf(call);
      while (current !== undefined) {
        if (isFunctionNode(current)) {
          const owner = parentOf(current);
          const callee = owner?.['callee'];
          const args = owner?.['arguments'];
          if (
            owner?.['type'] === 'CallExpression' &&
            isRecord(callee) &&
            callee['type'] === 'Identifier' &&
            DEFERRING_CALLS.has(String(callee['name'])) &&
            Array.isArray(args) &&
            args[0] === current
          ) {
            return true;
          }
        }
        current = parentOf(current);
      }
      return false;
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const startsOp = isCoreRun(call) || isContextUse(call);
        const parent = parentOf(call);
        if (startsOp) {
          const voided = parent?.['type'] === 'UnaryExpression' && parent['operator'] === 'void';
          if (voided || inDeferredCallback(call))
            context.report({ node, messageId: 'detachedWork' });
          return;
        }
        if (!isOpBuild(call, names) || !inDeferredCallback(call)) return;
        if (parent?.['type'] === 'CallExpression' && (isCoreRun(parent) || isContextUse(parent))) {
          return;
        }
        context.report({ node, messageId: 'detachedWork' });
      },
    };
  },
});
