import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rootIdentifier } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { effectBindingsOf, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { importedNames, isImportedCallee, resolvesToImport, scopeOf } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

/** Names of the free helpers that build a chain. */
export const CHAIN_HELPERS: ReadonlySet<string> = new Set(['pipe', 'flow']);

function isChainSource(source: string): boolean {
  return (
    source === 'effect' || source.startsWith('effect/') || source.startsWith('@better-effect/')
  );
}

/** Reports `pipe(...)`, `flow(...)` and `.pipe(...)` chains that involve an Effect or better-effect binding. */
export const noPipeChainsRule: YagniRule = defineYagniRule({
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

    /** True when the identifier resolves to an import of effect or better-effect (nearer declarations shadow it). */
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

    /** `pipe` / `flow` of `effect` as a bare name: root import, or an alias of the `effect/Function` import. */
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
        const args = Array.isArray(call['arguments'])
          ? (call['arguments'] as readonly unknown[])
          : [];
        if (isRooted(callee['object']) || args.some((argument) => isRooted(argument))) {
          context.report({ node: asNode(property), messageId: 'pipeChain' });
        }
      },
    };
  },
});
