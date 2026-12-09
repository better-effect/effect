import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, nodesOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { enclosingFunction } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { FAILURE_TAG_KEYS } from '../kit/failure-tag.ts';
import {
  discriminantObject,
  endsExhaustively,
  endsInExit,
  isSideEffectFree,
  newClauseText,
} from './no-nonexhaustive-switch/clauses.ts';
import { messagesOf } from '../catalogue.ts';

export interface NoNonexhaustiveSwitchOptions {
  readonly keys: readonly string[];
}

export const DEFAULT_TAG_SWITCH_KEYS: readonly string[] = Object.freeze([
  ...FAILURE_TAG_KEYS,
  'kind',
]);

export const DEFAULT_NO_NONEXHAUSTIVE_SWITCH_OPTIONS: NoNonexhaustiveSwitchOptions = Object.freeze({
  keys: DEFAULT_TAG_SWITCH_KEYS,
});

function canInsertDefault(
  statement: NodeRecord,
  target: NodeRecord,
  fallback: NodeRecord | undefined,
  last: NodeRecord | undefined,
): last is NodeRecord {
  return (
    fallback === undefined &&
    last !== undefined &&
    enclosingFunction(statement) !== undefined &&
    isSideEffectFree(target) &&
    endsInExit(last)
  );
}

export const noNonexhaustiveSwitchRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-nonexhaustive-switch',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { keys: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Require an exhaustive default in a switch on a failure tag or a kind.',
      },
      messages: messagesOf('no-nonexhaustive-switch'),
    },
    defaultOptions: [DEFAULT_NO_NONEXHAUSTIVE_SWITCH_OPTIONS],
    createOnce: (context) => {
      let keys: readonly string[] = DEFAULT_TAG_SWITCH_KEYS;

      return {
        before(): void {
          const [options] = readOptions<readonly [NoNonexhaustiveSwitchOptions]>(context, [
            DEFAULT_NO_NONEXHAUSTIVE_SWITCH_OPTIONS,
          ]);
          keys = options.keys;
        },
        SwitchStatement(node: Node): void {
          const statement = asRecord(node);
          const clauses = nodesOf(statement['cases']);
          if (clauses.length === 0) return;
          const target = discriminantObject(statement['discriminant'], keys);
          if (target === undefined) return;
          const fallback = clauses.find((clause) => clause['test'] === null);
          if (fallback !== undefined && endsExhaustively(fallback)) return;
          const last = clauses[clauses.length - 1];
          const fixable = canInsertDefault(statement, target, fallback, last);
          const text = context.sourceCode.text;
          context.report({
            node,
            messageId: 'nonExhaustiveSwitch',
            ...(fixable
              ? {
                  fix: (fixer: Fixer) =>
                    fixer.insertTextAfterRange(
                      [rangeOf(last)[0], rangeOf(last)[1]],
                      newClauseText(
                        text,
                        statement,
                        clauses,
                        context.sourceCode.getText(asNode(target)),
                      ),
                    ),
                }
              : {}),
          });
        },
      };
    },
  }),
);
