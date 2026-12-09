import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { freshName, hoistableStatement } from '../kit/hoist.ts';
import { wrapperChain } from '../kit/wrappers.ts';
import type { WrapperLink } from '../kit/wrappers.ts';
import { messagesOf } from '../catalogue.ts';

/** Deepest allowed nesting of wrapper calls (the voice decision caps it at 2). */
export const DEFAULT_MAX_WRAPPER_DEPTH = 2;

/** Options of `max-wrapper-depth`. */
export interface MaxWrapperDepthOptions {
  /** Deepest allowed nesting of wrapper calls. */
  readonly max: number;
}

/** Default options. */
export const DEFAULT_MAX_WRAPPER_DEPTH_OPTIONS: MaxWrapperDepthOptions = Object.freeze({
  max: DEFAULT_MAX_WRAPPER_DEPTH,
});

/** The `const name = <call>` declaration the call initialises, or undefined. */
function constBinding(
  call: NodeRecord,
): { readonly declaration: NodeRecord; readonly id: NodeRecord } | undefined {
  const declarator = call['parent'];
  if (!isRecord(declarator) || declarator['type'] !== 'VariableDeclarator') return undefined;
  const declaration = declarator['parent'];
  const id = declarator['id'];
  if (declarator['init'] !== call || !isRecord(id) || id['type'] !== 'Identifier') return undefined;
  if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
  return { declaration, id };
}

/** Reports wrapper calls nested deeper than the limit. */
export const maxWrapperDepthRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'max-wrapper-depth',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { max: { type: 'integer', minimum: 1 } },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report wrappers nested deeper than the limit.' },
      messages: messagesOf('max-wrapper-depth'),
    },
    defaultOptions: [DEFAULT_MAX_WRAPPER_DEPTH_OPTIONS],
    createOnce: (context) => {
      let names: ReadonlyMap<string, BeName> = new Map();
      let namespaces: ReadonlyMap<string, string> = new Map();
      let max = DEFAULT_MAX_WRAPPER_DEPTH;

      const chainOf = (call: NodeRecord): readonly WrapperLink[] =>
        wrapperChain(call, names, namespaces);

      /** The call is an inner link of a wrapper chain that starts higher up. */
      const isInnerLink = (call: NodeRecord): boolean => {
        const parent = call['parent'];
        if (!isRecord(parent) || parent['type'] !== 'CallExpression') return false;
        const link = chainOf(parent)[0];
        if (link === undefined) return false;
        const args = parent['arguments'];
        return Array.isArray(args) && (args as readonly unknown[])[link.opArgIndex] === call;
      };

      /** Suggestion that moves the call at level `max + 1` into a constant before the statement. */
      const suggestionFor = (call: NodeRecord, chain: readonly WrapperLink[]) => {
        const binding = constBinding(call);
        if (binding === undefined) return [];
        const { declaration, id } = binding;
        const target = hoistableStatement(asNode(declaration));
        const inner = chain[max]?.call;
        if (target === undefined || inner === undefined) return [];
        const text = context.sourceCode.text;
        const name = freshName(
          context.sourceCode.getScope(
            asNode(declaration) as unknown as Parameters<typeof context.sourceCode.getScope>[0],
          ),
          `${String(id['name'])}Inner`,
        );
        const [statementStart] = rangeOf(asRecord(target.statement));
        const [innerStart, innerEnd] = rangeOf(inner);
        const lineStart = text.lastIndexOf('\n', statementStart - 1) + 1;
        const lead = text.slice(lineStart, statementStart);
        const indent = lead.trim() === '' ? lead : '';
        return [
          {
            messageId: 'extractInner',
            data: { name },
            fix: (fixer: Fixer) => [
              fixer.insertTextBeforeRange(
                [statementStart, statementStart],
                `const ${name} = ${text.slice(innerStart, innerEnd)};\n${indent}`,
              ),
              fixer.replaceTextRange([innerStart, innerEnd], name),
            ],
          },
        ];
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [MaxWrapperDepthOptions]>(context, [
            DEFAULT_MAX_WRAPPER_DEPTH_OPTIONS,
          ]);
          max = options.max;
        },
        Program(program: Node): void {
          names = betterEffectNames(program);
          namespaces = betterEffectNamespaces(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const chain = chainOf(call);
          if (chain.length <= max || isInnerLink(call)) return;
          context.report({
            node,
            messageId: 'wrapperTooDeep',
            data: { depth: chain.length, max },
            suggest: suggestionFor(call, chain),
          });
        },
      };
    },
  }),
);
