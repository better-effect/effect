import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import { plainClassRewrite } from './migrate-tagged-error/data-class.ts';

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

/** Name that a class gets as tag: its own name, or the const it is assigned to. */
function tagName(klass: NodeRecord): string | undefined {
  const own = className(klass);
  if (own !== undefined) return own;
  const parent = parentOf(klass);
  if (parent === undefined || parent['type'] !== 'VariableDeclarator') return undefined;
  const id = parent['id'];
  return isRecord(id) && id['type'] === 'Identifier' && typeof id['name'] === 'string'
    ? id['name']
    : undefined;
}

/** Rewrites Effect tagged errors and data classes into `Tagged(tag)` classes and plain classes. */
export const migrateTaggedErrorRule: YagniRule = defineYagniRule({
  name: 'migrate-tagged-error',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect tagged error and data classes with Tagged and plain classes.',
      url: guideUrl('tagged-errors'),
    },
    messages: messagesOf('migrate-tagged-error'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    const replaceRange = (
      node: Node,
      messageId: string,
      start: number,
      end: number,
      text: string,
    ): void => {
      context.report({
        node,
        messageId,
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
      });
    };
    const plainClass = (
      klass: NodeRecord,
      superClass: NodeRecord,
      tag: string | undefined,
      messageId: string,
    ): void => {
      const rewrite = plainClassRewrite(klass, superClass, tag, context.sourceCode);
      const node = asNode(superClass);
      if (rewrite === undefined) {
        context.report({ node, messageId: 'fallbackDataFields' });
        return;
      }
      const [start, end] = rewrite.range;
      replaceRange(node, messageId, start, end, rewrite.text);
      if (tag === undefined) context.report({ node, messageId: 'noteEquality' });
    };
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
          replaceRange(superNode, 'autoTaggedError', start, end, 'Tagged');
        } else if (used?.module === 'Data' && used.member === 'TaggedClass') {
          const args = superClass['arguments'];
          const tag =
            Array.isArray(args) && args.length === 1 && isRecord(args[0]) ? args[0] : undefined;
          if (tag === undefined) {
            context.report({ node: superNode, messageId: 'fallbackDataFields' });
          } else {
            plainClass(
              klass,
              superClass,
              context.sourceCode.getText(asNode(tag)),
              'autoTaggedClass',
            );
          }
        } else if (isRecord(callee) && callee['type'] === 'CallExpression') {
          const inner = resolve(callee['callee'], bindings);
          if (inner?.module === 'Schema' && inner.member === 'TaggedError') {
            context.report({ node: superNode, messageId: 'fallbackSchemaError' });
          }
        }
        return;
      }
      const used = resolve(superClass, bindings);
      if (used?.module !== 'Data') return;
      if (used.member === 'Class') {
        plainClass(klass, superClass, undefined, 'autoDataClass');
      } else if (used.member === 'Error') {
        const name = tagName(klass);
        if (name === undefined) {
          context.report({ node: superNode, messageId: 'fallbackAnonymous' });
          return;
        }
        const [start, end] = rangeOf(superClass);
        replaceRange(superNode, 'autoDataError', start, end, `Tagged('${name}')`);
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
