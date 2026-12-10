import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rootIdentifier } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { effectBindingsOf, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { importedNames, isImportedCallee, resolvesToImport, scopeOf } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { listOf } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

export const CHAIN_HELPERS: ReadonlySet<string> = new Set(['pipe', 'flow']);

function isChainSource(source: string): boolean {
  return (
    source === 'effect' || source.startsWith('effect/') || source.startsWith('@better-effect/')
  );
}

export const noPipeChainsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-pipe-chains',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report pipe, flow and .pipe chains that build an op.' },
      messages: messagesOf('no-pipe-chains'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let bindings: ReadonlyMap<string, EffectBinding> = new Map();
      let imports: ReadonlyMap<string, ImportedName> = new Map();

      const isEffectImport = (identifier: NodeRecord): boolean => {
        const name = String(identifier['name']);
        const entry = imports.get(name);
        return (
          entry !== undefined &&
          isChainSource(entry.source) &&
          resolvesToImport(scopeOf(context, identifier), name)
        );
      };

      const isRooted = (node: unknown): boolean => {
        const root = rootIdentifier(node);
        return root !== undefined && isEffectImport(root);
      };

      const isFreeChainHelper = (callee: NodeRecord): boolean => {
        if (callee['type'] === 'Identifier') {
          const entry = imports.get(String(callee['name']));
          if (entry === undefined || !isImportedCallee(context, callee)) return false;
          if (entry.source === 'effect') return CHAIN_HELPERS.has(entry.imported);
          const resolved = resolveEffectMember(asNode(callee), bindings);
          return (
            resolved !== undefined &&
            resolved.module === 'Function' &&
            CHAIN_HELPERS.has(resolved.member)
          );
        }
        const resolved = resolveEffectMember(asNode(callee), bindings);
        return (
          resolved !== undefined &&
          (resolved.module === 'Function' || resolved.module === '*') &&
          CHAIN_HELPERS.has(resolved.member)
        );
      };

      return {
        Program(program: Node): void {
          bindings = effectBindingsOf(program);
          imports = importedNames(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const callee = call['callee'];
          if (!isRecord(callee)) return;
          if (isFreeChainHelper(callee)) {
            context.report({ node: asNode(callee), messageId: 'pipeChain' });
            return;
          }
          const property = callee['property'];
          if (
            callee['type'] !== 'MemberExpression' ||
            callee['computed'] === true ||
            !isRecord(property) ||
            property['name'] !== 'pipe'
          ) {
            return;
          }
          const args = Array.isArray(call['arguments']) ? listOf(call['arguments']) : [];
          if (isRooted(callee['object']) || args.some((argument) => isRooted(argument))) {
            context.report({ node: asNode(property), messageId: 'pipeChain' });
          }
        },
      };
    },
  }),
);
