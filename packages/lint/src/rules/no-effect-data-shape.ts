import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';
import { isTagKey, keyName } from '../kit/failure-provenance.ts';
import { listOf } from '../kit/node-guards.ts';

export const EFFECT_SHAPE_TAGS: readonly string[] = Object.freeze([
  'Some',
  'None',
  'Left',
  'Right',
  'Success',
  'Failure',
]);

const OPTION_TAGS: readonly string[] = Object.freeze(['Some', 'None']);

export const DEFAULT_ALLOW_TAGS: readonly string[] = Object.freeze([]);

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);

function isTagAccess(node: unknown): boolean {
  return isRecord(node) && node['type'] === 'MemberExpression' && keyName(node) === '_tag';
}

function literalTypes(type: unknown): readonly NodeRecord[] {
  if (!isRecord(type)) return [];
  if (type['type'] === 'TSUnionType' && Array.isArray(type['types'])) {
    return listOf(type['types']).flatMap(literalTypes);
  }
  const literal = type['type'] === 'TSLiteralType' ? type['literal'] : undefined;
  return isRecord(literal) ? [literal] : [];
}

export const noEffectDataShapeRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-effect-data-shape',
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: { allowTags: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Report objects and comparisons that use an Effect data shape (`_tag`).',
      },
      messages: messagesOf('no-effect-data-shape'),
    },
    defaultOptions: [{ allowTags: DEFAULT_ALLOW_TAGS }],
    createOnce: (context) => {
      let allowTags: readonly string[] = DEFAULT_ALLOW_TAGS;

      const check = (literal: unknown): void => {
        const text = stringTextOf(literal);
        if (
          text === undefined ||
          !isRecord(literal) ||
          !EFFECT_SHAPE_TAGS.includes(text) ||
          allowTags.includes(text)
        ) {
          return;
        }
        context.report({
          node: asNode(literal),
          messageId: OPTION_TAGS.includes(text) ? 'optionDataShape' : 'resultDataShape',
        });
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly allowTags: readonly string[] }]>(
            context,
            [{ allowTags: DEFAULT_ALLOW_TAGS }],
          );
          allowTags = options.allowTags;
        },
        Property(node: Node): void {
          const property = asRecord(node);
          const parent = property['parent'];
          if (
            isRecord(parent) &&
            parent['type'] === 'ObjectExpression' &&
            isTagKey(property['key'], property['computed'])
          ) {
            check(property['value']);
          }
        },
        BinaryExpression(node: Node): void {
          const expression = asRecord(node);
          const operator = expression['operator'];
          if (typeof operator !== 'string' || !COMPARISONS.has(operator)) return;
          if (isTagAccess(expression['left'])) check(expression['right']);
          if (isTagAccess(expression['right'])) check(expression['left']);
        },
        SwitchCase(node: Node): void {
          const clause = asRecord(node);
          const statement = clause['parent'];
          if (isRecord(statement) && isTagAccess(statement['discriminant'])) check(clause['test']);
        },
        TSPropertySignature(node: Node): void {
          const signature = asRecord(node);
          if (!isTagKey(signature['key'], signature['computed'])) return;
          const annotation = signature['typeAnnotation'];
          const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
          for (const literal of literalTypes(type)) check(literal);
        },
      };
    },
  }),
);
