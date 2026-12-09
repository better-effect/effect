import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, literalOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { declaredLiteral, isIgnoredRead, touchesEffect } from './no-underscore-tag/shapes.ts';
import {
  isCertainFailureRead,
  isErrorOrTaggedClass,
  isTagKey,
  renameTagRead,
} from '../kit/failure-provenance.ts';
import { coreNames } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { messagesOf } from '../catalogue.ts';

/** Options of `no-underscore-tag`. */
export interface NoUnderscoreTagOptions {
  /** Tag values left to `no-effect-data-shape`; a use with one of these literals is not reported. */
  readonly ignoreTags: readonly string[];
}

/** Default of `ignoreTags`: the six Effect data-shape tags. */
export const DEFAULT_IGNORE_TAGS: readonly string[] = Object.freeze([
  'Some',
  'None',
  'Left',
  'Right',
  'Success',
  'Failure',
]);

/** Default options. */
export const DEFAULT_NO_UNDERSCORE_TAG_OPTIONS: NoUnderscoreTagOptions = Object.freeze({
  ignoreTags: DEFAULT_IGNORE_TAGS,
});

type Edit = ReturnType<Fixer['replaceTextRange']>;

/** Reports every use of the `_tag` discriminant (DL-58: `name` is the discriminant); autofixes the three shapes whose provenance is certain, suggests `name` on other member access. */
export const noUnderscoreTagRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-underscore-tag',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { ignoreTags: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report the _tag discriminant; errors are told apart by name.' },
      messages: messagesOf('no-underscore-tag'),
    },
    defaultOptions: [DEFAULT_NO_UNDERSCORE_TAG_OPTIONS],
    createOnce: (context) => {
      let ignored: readonly string[] = DEFAULT_IGNORE_TAGS;
      let skip = false;
      let names: CoreNames = new Map();

      /** Edit that renames the member access to `name`, keeping everything before the key. */
      const rename = (member: NodeRecord, property: NodeRecord): ((fixer: Fixer) => Edit) => {
        const [start, end, text] = renameTagRead(context.sourceCode.text, member, property);
        return (fixer) => fixer.replaceTextRange([start, end], text);
      };

      const reportKey = (key: unknown, literal: string | undefined): void => {
        if (!isRecord(key) || literal === undefined || ignored.includes(literal)) return;
        context.report({ node: asNode(key), messageId: 'underscoreTag' });
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [NoUnderscoreTagOptions]>(context, [
            DEFAULT_NO_UNDERSCORE_TAG_OPTIONS,
          ]);
          ignored = options.ignoreTags;
        },
        Program(program: Node): void {
          skip = touchesEffect(program);
          names = coreNames(program);
        },
        MemberExpression(node: Node): void {
          if (skip) return;
          const member = asRecord(node);
          const property = member['property'];
          if (!isRecord(property) || !isTagKey(property, member['computed'])) return;
          if (isIgnoredRead(member, ignored)) return;
          if (isCertainFailureRead(member, names)) {
            const edit = rename(member, property);
            context.report({ node: asNode(property), messageId: 'underscoreTag', fix: edit });
            return;
          }
          context.report({
            node: asNode(property),
            messageId: 'underscoreTag',
            suggest: [{ messageId: 'useName', fix: rename(member, property) }],
          });
        },
        Property(node: Node): void {
          if (skip) return;
          const property = asRecord(node);
          const owner = parentOf(property);
          if (
            owner?.['type'] !== 'ObjectExpression' ||
            !isTagKey(property['key'], property['computed'])
          ) {
            return;
          }
          reportKey(property['key'], literalOf(property['value']));
        },
        PropertyDefinition(node: Node): void {
          if (skip) return;
          const property = asRecord(node);
          if (!isTagKey(property['key'], property['computed'])) return;
          const key = property['key'];
          const literal = literalOf(property['value']);
          const cls = parentOf(parentOf(property) ?? property);
          if (
            isRecord(key) &&
            literal !== undefined &&
            !ignored.includes(literal) &&
            property['computed'] !== true &&
            isErrorOrTaggedClass(cls, names)
          ) {
            const [start, end] = rangeOf(key);
            context.report({
              node: asNode(key),
              messageId: 'underscoreTag',
              fix: (fixer) => fixer.replaceTextRange([start, end], 'name'),
            });
            return;
          }
          reportKey(key, literal);
        },
        TSPropertySignature(node: Node): void {
          if (skip) return;
          const property = asRecord(node);
          if (!isTagKey(property['key'], property['computed'])) return;
          reportKey(property['key'], declaredLiteral(property));
        },
      };
    },
  }),
);
