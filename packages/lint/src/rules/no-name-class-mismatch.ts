import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { taggedHeritage } from '../kit/failure-tag.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { superTypeArgs } from '../kit/text.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `allowedBases` option: base classes that are already tagged or deliberately plain. */
export const DEFAULT_ALLOWED_BASES: readonly string[] = Object.freeze([
  'TimeoutLimitError',
  'OpFailure',
]);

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

/** Quote character a replacement of `tag` keeps: the literal's own quote, or a backtick for a template literal. */
function quoteOf(tag: NodeRecord): string {
  return tag['type'] === 'TemplateLiteral' ? '`' : String(tag['raw']).charAt(0);
}

/** Requires failure classes to extend `NamedError(name)` with a string equal to the class name (H7: that string is `name`); the rename is only ever a suggestion (decision #63), it can break `recover(op, { OldName })` elsewhere. */
export const noNameClassMismatchRule: YagniRule = defineYagniRule({
  name: 'no-name-class-mismatch',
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
      description:
        'Require failure classes to extend NamedError with a tag equal to the class name.',
    },
    messages: messagesOf('no-name-class-mismatch'),
  },
  defaultOptions: [{ allowedBases: DEFAULT_ALLOWED_BASES }],
  createOnce: (context) => {
    let allowed: ReadonlySet<string> = new Set(DEFAULT_ALLOWED_BASES);
    let bindings: Bindings = new Map();
    let beNames: ReadonlyMap<string, BeName> = new Map();
    let beNamespaces: ReadonlyMap<string, string> = new Map();

    /** `NamedError('X')<...>` reads as an instantiation expression in some parsers; the call inside is what matters. */
    const baseExpression = (base: NodeRecord): NodeRecord => {
      const inner = base['expression'];
      return base['type'] === 'TSInstantiationExpression' && isRecord(inner) ? inner : base;
    };

    /** Innermost callee of a curried call such as `Schema.TaggedError<Y>()('Y', {})`. */
    const innerCallee = (base: NodeRecord): NodeRecord | undefined => {
      let current: unknown = base['callee'];
      while (
        isRecord(current) &&
        (current['type'] === 'CallExpression' || current['type'] === 'TSInstantiationExpression')
      ) {
        current = current['type'] === 'CallExpression' ? current['callee'] : current['expression'];
      }
      return isRecord(current) ? current : undefined;
    };

    const isEffectTaggedError = (base: NodeRecord): boolean => {
      const callee = innerCallee(base);
      if (base['type'] !== 'CallExpression' || callee === undefined) return false;
      if (callee['type'] !== 'MemberExpression') return false;
      const use = resolveEffectMember(asNode(callee), bindings);
      return (use?.module === 'Data' || use?.module === 'Schema') && use.member === 'TaggedError';
    };

    const checkTagged = (node: NodeRecord, call: NodeRecord): void => {
      const name = isRecord(node['id']) ? node['id']['name'] : undefined;
      const args = call['arguments'];
      const first: unknown = Array.isArray(args) ? (args as readonly unknown[])[0] : undefined;
      const tag = stringTextOf(first);
      if (typeof name !== 'string' || !isRecord(first) || tag === undefined || tag === name) return;
      const quote = quoteOf(first);
      const [start, end] = rangeOf(first);
      context.report({
        node: asNode(first),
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
                    fixer.replaceTextRange([start, end], `NamedError('${name}')<{}>`),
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
      const tagged = taggedHeritage({ ...record, superClass: base }, beNames, beNamespaces);
      if (tagged !== undefined) {
        checkTagged(record, tagged);
      } else if (isEffectTaggedError(base)) {
        context.report({ node: asNode(superClass), messageId: 'notTagged' });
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
        beNames = betterEffectNames(program);
        beNamespaces = betterEffectNamespaces(program);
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
