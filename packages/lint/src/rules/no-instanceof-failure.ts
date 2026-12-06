import type { Context, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { FAILURE_TAG_KEYS } from '../kit/failure-tag.ts';
import { failureClassesOf } from './no-instanceof-failure/classes.ts';
import type { FailureClass } from './no-instanceof-failure/classes.ts';
import { isTypedFailureOperand, needsParens } from './no-instanceof-failure/operand.ts';
import { messagesOf } from '../catalogue.ts';

/** Options of `no-instanceof-failure`. */
export interface NoInstanceofFailureOptions {
  /** Extra identifiers treated as failure classes (reported without fix, their tag is unknown). */
  readonly failureClasses: readonly string[];
}

/** Default of `failureClasses`. */
export const DEFAULT_FAILURE_CLASSES: readonly string[] = Object.freeze([]);

/** Default options. */
export const DEFAULT_NO_INSTANCEOF_FAILURE_OPTIONS: NoInstanceofFailureOptions = Object.freeze({
  failureClasses: DEFAULT_FAILURE_CLASSES,
});

/** True when `parent` is `!<binary>`. */
function isNegation(parent: NodeRecord | undefined, binary: NodeRecord): boolean {
  return (
    parent?.['type'] === 'UnaryExpression' &&
    parent['operator'] === '!' &&
    parent['argument'] === binary
  );
}

/** Reports `instanceof` on a failure class and rewrites it to a tag comparison when that is certain to compile. */
export const noInstanceofFailureRule: YagniRule = defineYagniRule({
  name: 'no-instanceof-failure',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { failureClasses: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Compare failures by tag instead of with instanceof.' },
    messages: messagesOf('no-instanceof-failure'),
  },
  defaultOptions: [DEFAULT_NO_INSTANCEOF_FAILURE_OPTIONS],
  createOnce: (context) => {
    let listed: readonly string[] = DEFAULT_FAILURE_CLASSES;
    let classes: ReadonlyMap<string, FailureClass> = new Map();
    /** The H7 failure discriminant `name` (DL-58, DV-35); the fix never writes the legacy `_tag`. */
    const key = FAILURE_TAG_KEYS[0] ?? 'name';

    const scopeOf = (node: NodeRecord): ReturnType<Context['sourceCode']['getScope']> =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    /** Replacement text and range, or undefined when the rewrite is not certain to compile. */
    const rewrite = (
      binary: NodeRecord,
      left: NodeRecord,
      found: FailureClass,
    ): { readonly range: readonly [number, number]; readonly text: string } | undefined => {
      if (found.derived || found.tag === undefined) return undefined;
      if (left['type'] !== 'Identifier') return undefined;
      const name = String(left['name']);
      if (!isTypedFailureOperand(scopeOf(left), name, classes)) return undefined;
      const parent = parentOf(binary);
      const negated = isNegation(parent, binary);
      const outer = negated && parent !== undefined ? parent : binary;
      const comparison = `${name}.${key} ${negated ? '!==' : '==='} '${found.tag}'`;
      const text = needsParens(parentOf(outer), outer) ? `(${comparison})` : comparison;
      return { range: rangeOf(outer), text };
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [NoInstanceofFailureOptions]>(context, [
          DEFAULT_NO_INSTANCEOF_FAILURE_OPTIONS,
        ]);
        listed = options.failureClasses;
      },
      Program(program: Node): void {
        const timeouts: string[] = [];
        for (const [local, imported] of coreNames(program)) {
          if (imported === 'TimeoutLimitError') timeouts.push(local);
        }
        classes = failureClassesOf(program, timeouts, listed);
      },
      BinaryExpression(node: Node): void {
        const binary = asRecord(node);
        if (binary['operator'] !== 'instanceof') return;
        const right = binary['right'];
        const left = binary['left'];
        if (!isRecord(right) || right['type'] !== 'Identifier' || !isRecord(left)) return;
        const name = String(right['name']);
        const found = classes.get(name);
        if (found === undefined) return;
        const edit = rewrite(binary, left, found);
        context.report({
          node: asNode(binary),
          messageId: 'instanceofFailure',
          data: { name },
          ...(edit === undefined
            ? {}
            : {
                fix: (fixer: Fixer) =>
                  fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text),
              }),
        });
      },
    };
  },
});
