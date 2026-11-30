import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

function resolve(node: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(node)) return undefined;
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'Identifier') return undefined;
  return resolveEffectMember(asNode(node), bindings);
}

function className(klass: NodeRecord): string | undefined {
  const id = klass['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
}

/** Rewrites `Data.TaggedError(tag)` heritage into `Tagged(tag)`. */
export const migrateTaggedErrorRule: YagniRule = defineYagniRule({
  name: 'migrate-tagged-error',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect tagged error classes with Tagged.',
      url: guideUrl('tagged-errors'),
    },
    messages: {
      autoTaggedError:
        'Extend `Tagged(tag)` instead of `Data.TaggedError(tag)`; see `#tagged-errors`.',
      suggestTaggedFromError:
        '`Data.Error` carries no tag; consider `Tagged(name)`; see `#tagged-errors`.',
      useTagged: 'Extend `Tagged` with the class name as tag.',
      manualSchemaError: '`Schema.TaggedError` has no automatic migration; see `#tagged-errors`.',
      manualTaggedClass: 'Tagged data classes have no automatic migration; see `#tagged-errors`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    const visitClass = (node: Node): void => {
      const klass = asRecord(node);
      const superClass = klass['superClass'];
      if (!isRecord(superClass)) return;
      const superNode = asNode(superClass);
      if (superClass['type'] === 'CallExpression') {
        const callee = superClass['callee'];
        const used = resolve(callee, bindings);
        if (used?.module === 'Data' && used.member === 'TaggedError' && isRecord(callee)) {
          const [start, end] = rangeOf(callee);
          context.report({
            node: superNode,
            messageId: 'autoTaggedError',
            fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], 'Tagged'),
          });
        } else if (used?.module === 'Data' && used.member === 'TaggedClass') {
          context.report({ node: superNode, messageId: 'manualTaggedClass' });
        } else if (isRecord(callee) && callee['type'] === 'CallExpression') {
          const inner = resolve(callee['callee'], bindings);
          if (inner?.module === 'Schema' && inner.member === 'TaggedError') {
            context.report({ node: superNode, messageId: 'manualSchemaError' });
          }
        }
        return;
      }
      const used = resolve(superClass, bindings);
      if (used?.module !== 'Data') return;
      if (used.member === 'Class') {
        context.report({ node: superNode, messageId: 'manualTaggedClass' });
      } else if (used.member === 'Error') {
        const name = className(klass);
        const [start, end] = rangeOf(superClass);
        context.report({
          node: superNode,
          messageId: 'suggestTaggedFromError',
          suggest:
            name === undefined
              ? []
              : [
                  {
                    messageId: 'useTagged',
                    fix: (fixer: Fixer) =>
                      fixer.replaceTextRange([start, end], `Tagged('${name}')`),
                  },
                ],
        });
      }
    };
    return {
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      ClassDeclaration: visitClass,
      ClassExpression: visitClass,
    };
  },
});
