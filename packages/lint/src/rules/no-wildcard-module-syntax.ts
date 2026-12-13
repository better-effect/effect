import type { Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asRecord, nodesOf, stringTextOf } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

function hasNamespaceSpecifier(node: Node): boolean {
  return nodesOf(asRecord(node)['specifiers']).some(
    (specifier) => specifier['type'] === 'ImportNamespaceSpecifier',
  );
}

function importKindOf(node: Node): string {
  return asRecord(node)['importKind'] === 'type' ? 'import type * as' : 'import * as';
}

function exportKindOf(node: Node): string {
  const record = asRecord(node);
  const typed = record['exportKind'] === 'type';
  const named = record['exported'] !== null && record['exported'] !== undefined;
  if (named) return typed ? 'export type * as' : 'export * as';
  return typed ? 'export type *' : 'export *';
}

function sourceOf(node: Node): string | undefined {
  return stringTextOf(asRecord(node)['source']);
}

export const noWildcardModuleSyntaxRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-wildcard-module-syntax',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report every import and re-export of a whole module under one name.' },
      messages: messagesOf('no-wildcard-module-syntax'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      ImportDeclaration(node: Node): void {
        if (!hasNamespaceSpecifier(node)) return;
        const source = sourceOf(node);
        if (source === undefined) return;
        context.report({
          node,
          messageId: 'wildcardImport',
          data: { source, kind: importKindOf(node) },
        });
      },
      ExportAllDeclaration(node: Node): void {
        const source = sourceOf(node);
        if (source === undefined) return;
        context.report({
          node,
          messageId: 'wildcardReExport',
          data: { source, kind: exportKindOf(node) },
        });
      },
    }),
  }),
);
