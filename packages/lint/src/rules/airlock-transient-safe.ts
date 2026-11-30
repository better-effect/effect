import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreMemberOf, coreNames, coreNamespaces } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `marker` option: the prefix a justification comment must start with. */
export const DEFAULT_SAFE_MARKER = 'safe:';

/** One comment as the rule needs it: its text and its source range. */
interface CommentSpan {
  readonly value: string;
  readonly start: number;
  readonly end: number;
}

/** Punctuation allowed between a trailing comment and the element it justifies. */
const CLOSERS = /^[\s,\]\)\};]*$/;

/** Expression wrappers that are looked through to reach an array literal. */
const WRAPPERS: ReadonlySet<string> = new Set(['TSAsExpression', 'TSSatisfiesExpression']);

/** True when the comment text starts with `marker` followed by non-blank text. */
function justifies(comment: CommentSpan, marker: string): boolean {
  const text = comment.value.trim();
  return text.startsWith(marker) && text.slice(marker.length).trim() !== '';
}

function unwrap(node: NodeRecord): NodeRecord {
  let current = node;
  while (WRAPPERS.has(String(current['type'])) && isRecord(current['expression'])) {
    current = current['expression'];
  }
  return current;
}

function isTransientKey(property: NodeRecord): boolean {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return false;
  }
  return key['name'] === 'transient' || key['value'] === 'transient';
}

/** Requires a justification comment next to every entry of an airlock `transient` list. */
export const airlockTransientSafeRule: YagniRule = defineYagniRule({
  name: 'airlock-transient-safe',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { marker: { type: 'string' } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Require a justification comment next to every airlock `transient` entry.',
    },
    messages: messagesOf('airlock-transient-safe'),
  },
  defaultOptions: [{ marker: DEFAULT_SAFE_MARKER }],
  createOnce: (context) => {
    let marker = DEFAULT_SAFE_MARKER;
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();
    let comments: readonly CommentSpan[] = [];

    /** A comment directly before the element on its line, or directly after it (and its comma) on its line. */
    const isJustified = (element: NodeRecord): boolean => {
      const text = context.sourceCode.text;
      const [start, end] = rangeOf(element);
      return comments.some((comment) => {
        if (!justifies(comment, marker)) return false;
        if (comment.end <= start) {
          const between = text.slice(comment.end, start);
          return !between.includes('\n') && between.trim() === '';
        }
        if (comment.start < end) return false;
        const between = text.slice(end, comment.start);
        return !between.includes('\n') && CLOSERS.test(between);
      });
    };

    const checkList = (list: NodeRecord): void => {
      for (const element of list['elements'] as readonly unknown[]) {
        if (!isRecord(element)) continue;
        if (element['type'] === 'SpreadElement') {
          context.report({ node: asNode(element), messageId: 'transientNotLiteral' });
        } else if (!isJustified(element)) {
          context.report({ node: asNode(element), messageId: 'transientUnjustified' });
        }
      }
    };

    const checkProperty = (property: NodeRecord): void => {
      const value = property['value'];
      if (!isRecord(value)) return;
      const list = unwrap(value);
      if (list['type'] === 'ArrayExpression' && Array.isArray(list['elements'])) checkList(list);
      else context.report({ node: asNode(value), messageId: 'transientNotLiteral' });
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [{ readonly marker: string }]>(context, [
          { marker: DEFAULT_SAFE_MARKER },
        ]);
        marker = options.marker;
      },
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
        comments = context.sourceCode.getAllComments().map((comment) => {
          const [start, end] = rangeOf(asRecord(comment as unknown as Node));
          return { value: comment.value, start, end };
        });
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        if (coreMemberOf(call['callee'], names, namespaces) !== 'airlock') return;
        const args = call['arguments'];
        const first: unknown = Array.isArray(args) ? args[0] : undefined;
        if (!isRecord(first) || first['type'] !== 'ObjectExpression') return;
        for (const property of first['properties'] as readonly unknown[]) {
          if (isRecord(property) && isTransientKey(property)) checkProperty(property);
        }
      },
    };
  },
});
