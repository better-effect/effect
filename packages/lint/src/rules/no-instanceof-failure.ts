import type { Fixer, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { isValueDefinition, valueVariable } from '../kit/const-base.ts';
import { coreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { FAILURE_TAG_KEYS } from '../kit/failure-tag.ts';
import { scopeOf } from '../kit/imports.ts';
import { quoteString } from '../kit/text.ts';
import { failureClassesOf } from './no-instanceof-failure/classes.ts';
import type { FailureClass, FailureClasses } from './no-instanceof-failure/classes.ts';
import { isTypedFailureOperand, needsParens } from './no-instanceof-failure/operand.ts';
import { messagesOf } from '../catalogue.ts';

export interface NoInstanceofFailureOptions {
  readonly failureClasses: readonly string[];
}

export const DEFAULT_FAILURE_CLASSES: readonly string[] = Object.freeze([]);

export const DEFAULT_NO_INSTANCEOF_FAILURE_OPTIONS: NoInstanceofFailureOptions = Object.freeze({
  failureClasses: DEFAULT_FAILURE_CLASSES,
});

function isNegation(parent: NodeRecord | undefined, binary: NodeRecord): boolean {
  return (
    parent?.['type'] === 'UnaryExpression' &&
    parent['operator'] === '!' &&
    parent['argument'] === binary
  );
}

function isOptionalParameter(definition: {
  readonly type: string;
  readonly name: unknown;
}): boolean {
  const { type, name } = definition;
  return type === 'Parameter' && isRecord(name) && name['optional'] === true;
}

function isTypedOperand(
  classes: FailureClasses | undefined,
  scope: Scope | null,
  name: string,
): boolean {
  const variable = valueVariable(scope, name);
  if (classes === undefined || variable === undefined) return false;
  const definition = variable.defs.find(isValueDefinition);
  if (definition !== undefined && isOptionalParameter(definition)) return false;
  return isTypedFailureOperand(variable.scope, name, classes.visibleFrom(variable.scope));
}

export const noInstanceofFailureRule: YagniRule = Object.freeze(
  defineYagniRule({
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
      let classes: FailureClasses | undefined;
      const key = FAILURE_TAG_KEYS[0] ?? 'name';

      const rewrite = (
        binary: NodeRecord,
        left: NodeRecord,
        found: FailureClass,
      ): { readonly range: readonly [number, number]; readonly text: string } | undefined => {
        if (found.derived || found.tag === undefined) return undefined;
        if (left['type'] !== 'Identifier') return undefined;
        const name = String(left['name']);
        if (!isTypedOperand(classes, scopeOf(context, left), name)) return undefined;
        const parent = parentOf(binary);
        const negated = isNegation(parent, binary);
        const outer = negated && parent !== undefined ? parent : binary;
        const comparison = `${name}.${key} ${negated ? '!==' : '==='} ${quoteString(found.tag)}`;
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
          classes = failureClassesOf(context, program, timeouts, listed);
        },
        BinaryExpression(node: Node): void {
          const binary = asRecord(node);
          if (binary['operator'] !== 'instanceof') return;
          const right = binary['right'];
          const left = binary['left'];
          if (!isRecord(right) || right['type'] !== 'Identifier' || !isRecord(left)) return;
          const name = String(right['name']);
          const found = classes?.at(scopeOf(context, right), name);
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
  }),
);
