import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import { coreNames, opBodyAt } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isFactoryOpBuild } from '../kit/factory-ops.ts';
import { isImportedCallee } from '../kit/imports.ts';

/** Exported names of the handle factories whose creation inside an op body is reported. */
export const DEFAULT_HANDLE_NAMES: readonly string[] = Object.freeze([
  'memo',
  'batch',
  'lazy',
  'resourceMap',
  'wire',
]);

/** Options of `no-handle-in-op-body`. */
export interface NoHandleInOpBodyOptions {
  /** Exported names (not local aliases) of the handle factories; a custom list replaces the default. */
  readonly names?: readonly string[];
}

/** Reports a `memo`, `batch`, `lazy`, `resourceMap` or `wire` handle created inside an op body . */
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
      description: 'Report a cache, batch, lazy, resource map or wire handle created inside an op.',
    },
    messages: {
      handleInOpBody:
        '`memo`, `batch`, `lazy`, `resourceMap` or `wire` is created inside an op, so every run builds a new cache. Fix: Create it once in a `wire` factory or at module level',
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
        const isImported = (callee: NodeRecord): boolean => isImportedCallee(context, callee);
        const isWireCall = (call: NodeRecord): boolean => {
          const callee = call['callee'];
          return (
            isRecord(callee) &&
            beCallee(callee, names, namespaces)?.name === 'wire' &&
            isImported(callee)
          );
        };
        /** True when the op body around `node` is a factory op: it runs once per wiring (T-1334). */
        const inFactoryOp = (body: NodeRecord): boolean => {
          const build = parentOf(body);
          return build !== undefined && isFactoryOpBuild(build, isWireCall);
        };
        const walk = (node: NodeRecord): void => {
          if (node['type'] === 'CallExpression') {
            const callee = node['callee'];
            const found = beCallee(callee, names, namespaces);
            const body =
              found !== undefined && isRecord(callee) && handleNames.includes(found.name)
                ? opBodyAt(node, opNames)
                : undefined;
            if (
              body !== undefined &&
              isRecord(callee) &&
              isImported(callee) &&
              !inFactoryOp(body)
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
