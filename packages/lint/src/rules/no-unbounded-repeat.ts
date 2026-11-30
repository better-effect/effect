import type { Context, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { beCallee, betterEffectNames, betterEffectNamespaces } from '../kit/be-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import { resolvesToImport } from '../kit/imports.ts';
import { hasSpread, objectProperty, optionsArgument } from '../kit/options.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Option keys of `repeat` that end it. */
export const REPEAT_BOUND_KEYS: readonly string[] = ['times', 'until', 'while'];

/** Reports a `repeat` that has no bound and no signal . */
export const noUnboundedRepeatRule: YagniRule = defineYagniRule({
  name: 'no-unbounded-repeat',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a repeat with no times, until or while bound and no signal.' },
    messages: {
      unboundedRepeat:
        '`repeat` has no `times` and no `until`, so only the signal can end it. Fix: Add a bound, or run it with a signal',
    },
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(program: Node): void {
      const names = betterEffectNames(program);
      const namespaces = betterEffectNamespaces(program);
      /** The better-effect export a call's callee names, when it resolves to the import. */
      const exportOf = (call: NodeRecord, wanted: string): boolean => {
        const callee = call['callee'];
        const found = beCallee(callee, names, namespaces);
        if (found?.name !== wanted || !isRecord(callee)) return false;
        const root = callee['type'] === 'MemberExpression' ? callee['object'] : callee;
        return (
          isRecord(root) &&
          root['type'] === 'Identifier' &&
          resolvesToImport(
            context.sourceCode.getScope(
              asNode(callee) as Parameters<Context['sourceCode']['getScope']>[0],
            ),
            String(root['name']),
          )
        );
      };
      const unbounded = (call: NodeRecord): boolean => {
        const options = optionsArgument(call, 1);
        if (options === 'opaque') return false;
        if (options === 'missing') return true;
        return (
          !hasSpread(options) &&
          REPEAT_BOUND_KEYS.every((key) => objectProperty(options, key) === undefined)
        );
      };
      const exemptBySignal = (call: NodeRecord): boolean => {
        const parent = parentOf(call);
        if (parent === undefined || parent['type'] !== 'CallExpression') return false;
        const args = parent['arguments'];
        if (!Array.isArray(args) || args[0] !== call || !exportOf(parent, 'run')) return false;
        const options = optionsArgument(parent, 2);
        if (options === 'missing') return false;
        if (options === 'opaque') return true;
        return hasSpread(options) || objectProperty(options, 'signal') !== undefined;
      };
      const walk = (node: NodeRecord): void => {
        if (
          node['type'] === 'CallExpression' &&
          exportOf(node, 'repeat') &&
          unbounded(node) &&
          !exemptBySignal(node)
        ) {
          context.report({ node: asNode(node), messageId: 'unboundedRepeat' });
        }
        for (const child of childNodes(node)) walk(child);
      };
      walk(asRecord(program));
    },
  }),
});
