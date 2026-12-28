import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { freshName, hoistableStatement } from '../kit/hoist.ts';
import { listOf, scopeAt } from '../kit/node-guards.ts';
import { wrapperChain } from '../kit/wrappers.ts';
import type { WrapperLink } from '../kit/wrappers.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_MAX_WRAPPER_DEPTH = 2;

export interface MaxWrapperDepthOptions {
  readonly max: number;
}

export const DEFAULT_MAX_WRAPPER_DEPTH_OPTIONS: MaxWrapperDepthOptions = Object.freeze({
  max: DEFAULT_MAX_WRAPPER_DEPTH,
});

function constBinding(
  call: NodeRecord,
): { readonly declaration: NodeRecord; readonly id: NodeRecord } | undefined {
  const declarator = call['parent'];
  if (!isRecord(declarator) || declarator['type'] !== 'VariableDeclarator') return undefined;
  const declaration = declarator['parent'];
  const id = declarator['id'];
  if (declarator['init'] !== call || !isRecord(id) || id['type'] !== 'Identifier') return undefined;
  if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
  if (listOf(declaration['declarations'])[0] !== declarator) return undefined;
  return { declaration, id };
}

function movesPastEvaluation(outerLinks: readonly WrapperLink[]): boolean {
  return outerLinks.some((link) => {
    const args = listOf(link.call['arguments']);
    for (let index = 0; index < link.opArgIndex; index += 1) {
      if (stringTextOf(args[index]) === undefined) return true;
    }
    return false;
  });
}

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
        wrapperChain(call, names, namespaces, context);

      const isInnerLink = (call: NodeRecord): boolean => {
        const parent = call['parent'];
        if (!isRecord(parent) || parent['type'] !== 'CallExpression') return false;
        const link = chainOf(parent)[0];
        if (link === undefined) return false;
        const args = parent['arguments'];
        return listOf(args)[link.opArgIndex] === call;
      };

      const suggestionFor = (call: NodeRecord, chain: readonly WrapperLink[]) => {
        const binding = constBinding(call);
        if (binding === undefined) return [];
        const { declaration, id } = binding;
        const target = hoistableStatement(asNode(declaration));
        const inner = chain[max]?.call;
        if (target === undefined || inner === undefined || movesPastEvaluation(chain.slice(0, max)))
          return [];
        const text = context.sourceCode.text;
        const scope = scopeAt(context.sourceCode, declaration);
        if (scope === null) return [];
        const name = freshName(scope, `${String(id['name'])}Inner`);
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
