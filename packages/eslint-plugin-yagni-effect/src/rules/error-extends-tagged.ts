import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { superTypeArgs } from '../kit/text.ts';

/** Default of the `allowedBases` option: base classes that are already tagged or deliberately plain. */
export const DEFAULT_ALLOWED_BASES: readonly string[] = ['Timeout', 'OpFailure'];

/** Native error constructors, judged like any identifier ending in `Error`. */
const NATIVE_ERRORS: ReadonlySet<string> = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'EvalError',
  'URIError',
  'AggregateError',
]);

type Bindings = ReadonlyMap<string, EffectBinding>;

function isErrorLike(name: string): boolean {
  return NATIVE_ERRORS.has(name) || name.endsWith('Error');
}

/** Requires failure classes to extend `Tagged(tag)` with a tag equal to the class name. */
export const errorExtendsTaggedRule: YagniRule = defineYagniRule({
  name: 'error-extends-tagged',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { allowedBases: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Require failure classes to extend Tagged with a tag equal to the class name.',
    },
    messages: {
      tagMismatch: 'The tag of this failure class must equal the class name.',
      extendsError: 'A failure class must extend `Tagged(tag)`, not an error class directly.',
      notTagged: 'This class still extends an Effect tagged error; migrate it to `Tagged(tag)`.',
      renameTag: 'Replace the tag with the class name.',
      extendTagged: "Extend `Tagged('<ClassName>')<{}>` instead.",
    },
  },
  defaultOptions: [{ allowedBases: DEFAULT_ALLOWED_BASES }],
  createOnce: (context) => {
    let allowed: ReadonlySet<string> = new Set(DEFAULT_ALLOWED_BASES);
    let bindings: Bindings = new Map();

    /** `Tagged('X')<...>` reads as an instantiation expression in some parsers; the call inside is what matters. */
    const baseExpression = (base: NodeRecord): NodeRecord => {
      const inner = base['expression'];
      return base['type'] === 'TSInstantiationExpression' && isRecord(inner) ? inner : base;
    };

    const isEffectTaggedError = (base: NodeRecord): boolean => {
      const callee = base['callee'];
      if (base['type'] !== 'CallExpression' || !isRecord(callee)) return false;
      if (callee['type'] !== 'MemberExpression') return false;
      const use = resolveEffectMember(asNode(callee), bindings);
      return (use?.module === 'Data' || use?.module === 'Schema') && use.member === 'TaggedError';
    };

    const checkTagged = (node: NodeRecord, base: NodeRecord): void => {
      const name = isRecord(node['id']) ? node['id']['name'] : undefined;
      const args = base['arguments'] as readonly NodeRecord[];
      const tag = args[0];
      if (typeof name !== 'string' || tag?.['type'] !== 'Literal') return;
      if (typeof tag['value'] !== 'string' || tag['value'] === name) return;
      const raw = String(tag['raw']);
      const quote = raw.charAt(0);
      const [start, end] = rangeOf(tag);
      context.report({
        node: asNode(tag),
        messageId: 'tagMismatch',
        suggest: [
          {
            messageId: 'renameTag',
            fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], `${quote}${name}${quote}`),
          },
        ],
      });
    };

    const checkError = (node: NodeRecord, base: NodeRecord, baseName: string): void => {
      if (!isErrorLike(baseName) || allowed.has(baseName)) return;
      const name = isRecord(node['id']) ? node['id']['name'] : undefined;
      const [start, end] = rangeOf(base);
      const suggestible = typeof name === 'string' && superTypeArgs(asNode(node)).length === 0;
      context.report({
        node: asNode(base),
        messageId: 'extendsError',
        ...(suggestible
          ? {
              suggest: [
                {
                  messageId: 'extendTagged',
                  fix: (fixer: Fixer) =>
                    fixer.replaceTextRange([start, end], `Tagged('${name}')<{}>`),
                },
              ],
            }
          : {}),
      });
    };

    const checkClass = (node: Node): void => {
      const record = asRecord(node);
      const superClass = record['superClass'];
      if (!isRecord(superClass)) return;
      const base = baseExpression(superClass);
      if (isEffectTaggedError(base)) {
        context.report({ node: asNode(superClass), messageId: 'notTagged' });
      } else if (base['type'] === 'CallExpression') {
        const callee = base['callee'];
        if (isRecord(callee) && callee['type'] === 'Identifier' && callee['name'] === 'Tagged') {
          checkTagged(record, base);
        }
      } else if (base['type'] === 'Identifier') {
        checkError(record, base, String(base['name']));
      }
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [{ readonly allowedBases: readonly string[] }]>(
          context,
          [{ allowedBases: DEFAULT_ALLOWED_BASES }],
        );
        allowed = new Set(options.allowedBases);
      },
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      ClassDeclaration: checkClass,
      ClassExpression: checkClass,
    };
  },
});
