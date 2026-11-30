import type { Context, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { beCallee, betterEffectNames, betterEffectNamespaces } from '../kit/be-imports.ts';
import { coreNames, opBodyAt } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolvesToImport } from '../kit/imports.ts';

/** Exported names of the handle factories whose creation inside an op body is reported. */
export const DEFAULT_HANDLE_NAMES: readonly string[] = ['memo', 'batch', 'lazy', 'keyed', 'wire'];

/** Options of `no-handle-in-op-body`. */
export interface NoHandleInOpBodyOptions {
  /** Exported names (not local aliases) of the handle factories; a custom list replaces the default. */
  readonly names?: readonly string[];
}

/** Reports a `memo`, `batch`, `lazy`, `keyed` or `wire` handle created inside an op body . */
export const noHandleInOpBodyRule: YagniRule = defineYagniRule({
  name: 'no-handle-in-op-body',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: { names: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Report a cache, batch, lazy, keyed or wire handle created inside an op.',
    },
    messages: {
      handleInOpBody:
        '`memo`, `batch`, `lazy`, `keyed` or `wire` is created inside an op, so every run builds a new cache. Fix: Create it once in a `wire` factory or at module level',
    },
  },
  defaultOptions: [{ names: DEFAULT_HANDLE_NAMES }],
  createOnce: (context) => {
    let handleNames: readonly string[] = DEFAULT_HANDLE_NAMES;
    return {
      before(): void {
        const [options] = readOptions<readonly [NoHandleInOpBodyOptions]>(context, [
          { names: DEFAULT_HANDLE_NAMES },
        ]);
        handleNames = options.names ?? DEFAULT_HANDLE_NAMES;
      },
      Program(program: Node): void {
        const opNames = coreNames(program);
        const names = betterEffectNames(program);
        const namespaces = betterEffectNamespaces(program);
        const isImported = (callee: NodeRecord): boolean => {
          const root = callee['type'] === 'MemberExpression' ? callee['object'] : callee;
          if (!isRecord(root) || root['type'] !== 'Identifier') return false;
          return resolvesToImport(
            context.sourceCode.getScope(
              asNode(callee) as Parameters<Context['sourceCode']['getScope']>[0],
            ),
            String(root['name']),
          );
        };
        const walk = (node: NodeRecord): void => {
          if (node['type'] === 'CallExpression') {
            const callee = node['callee'];
            const found = beCallee(callee, names, namespaces);
            if (
              found !== undefined &&
              isRecord(callee) &&
              handleNames.includes(found.name) &&
              isImported(callee) &&
              opBodyAt(node, opNames) !== undefined
            ) {
              context.report({ node: asNode(node), messageId: 'handleInOpBody' });
            }
          }
          for (const child of childNodes(node)) walk(child);
        };
        walk(asRecord(program));
      },
    };
  },
});
