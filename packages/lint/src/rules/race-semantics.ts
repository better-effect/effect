import type { Context, Node, Scope } from '@oxlint/plugins';
import { asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreMemberOf, coreNames, coreNamespaces } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolvesToImport } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

/** Asks the author to confirm every core `race` call: it means first to settle, not first success. */
export const raceSemanticsRule: YagniRule = defineYagniRule({
  name: 'race-semantics',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: {
      description:
        'Report core `race`, which means first to settle, where Effect code meant first success.',
    },
    messages: messagesOf('race-semantics'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    /** The identifier that carries the import: the callee itself, or the namespace of a member callee. */
    const rootOf = (callee: NodeRecord): NodeRecord | undefined => {
      if (callee['type'] === 'Identifier') return callee;
      const object = callee['object'];
      return isRecord(object) ? object : undefined;
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
      },
      CallExpression(node: Node): void {
        const callee = asRecord(node)['callee'];
        if (!isRecord(callee) || coreMemberOf(callee, names, namespaces) !== 'race') return;
        const root = rootOf(callee);
        if (root === undefined || !resolvesToImport(scopeOf(root), String(root['name']))) return;
        context.report({ node, messageId: 'raceSemantics' });
      },
    };
  },
});
