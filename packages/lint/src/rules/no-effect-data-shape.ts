import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** The `_tag` values that name an Effect data shape (Option, Either, Exit). */
export const EFFECT_SHAPE_TAGS: readonly string[] = [
  'Some',
  'None',
  'Left',
  'Right',
  'Success',
  'Failure',
];

/** Default of the `allowTags` option: no tag value is exempt. */
export const DEFAULT_ALLOW_TAGS: readonly string[] = [];

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);

/** True for the key `_tag` (identifier or string literal, not computed). */
function isTagKey(owner: NodeRecord): boolean {
  const key = owner['key'];
  if (owner['computed'] === true || !isRecord(key)) return false;
  return key['name'] === '_tag' || key['value'] === '_tag';
}

/** True for the member access `<expr>._tag`. */
function isTagAccess(node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return false;
  const property = node['property'];
  if (!isRecord(property)) return false;
  return node['computed'] === true
    ? property['value'] === '_tag'
    : property['type'] === 'Identifier' && property['name'] === '_tag';
}

/** Literal nodes of a type annotation: the type itself, or the members of a union. */
function literalTypes(type: unknown): readonly NodeRecord[] {
  if (!isRecord(type)) return [];
  if (type['type'] === 'TSUnionType' && Array.isArray(type['types'])) {
    return (type['types'] as readonly unknown[]).flatMap(literalTypes);
  }
  const literal = type['type'] === 'TSLiteralType' ? type['literal'] : undefined;
  return isRecord(literal) ? [literal] : [];
}

/** Reports the string literals that name an Effect data shape (`_tag` of Option, Either or Exit). */
export const noEffectDataShapeRule: YagniRule = defineYagniRule({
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
    docs: { description: 'Report objects and comparisons that use an Effect data shape (`_tag`).' },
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
      context.report({ node: asNode(literal), messageId: 'effectDataShape' });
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
        if (isRecord(parent) && parent['type'] === 'ObjectExpression' && isTagKey(property)) {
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
        if (!isTagKey(signature)) return;
        const annotation = signature['typeAnnotation'];
        const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
        for (const literal of literalTypes(type)) check(literal);
      },
    };
  },
});
