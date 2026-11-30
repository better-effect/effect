import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  accessOfParam,
  airlockWrappers,
  coreNames,
  isAirlockCallback,
  isFunctionNode,
  isOpBody,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isStringLiteral, memberName, someOutsideFunctions } from './no-signal-swallow/scan.ts';

type Edit = ReturnType<Fixer['replaceTextRange']>;

/** How `use and the run signal are reachable in the judged function (texts, or undefined when not bound). */
interface Reach {
  readonly use: string | undefined;
  readonly signal: string | undefined;
}

/** Reports a catch or `.catch` in an op that eats an abort. */
export const noSignalSwallowRule: YagniRule = defineYagniRule({
  name: 'no-signal-swallow',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a catch inside an op that handles an abort and never rethrows it.',
    },
    messages: {
      abortSwallowed:
        'This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened. Fix: Rethrow the abort, or move the recovery into `recover` or `orElse`.',
      rethrowAbort:
        'Rethrow the abort before the catch block handles the error. Fix: Add a check of the run signal that rethrows the error as the first statement of the catch block.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let wrappers: ReadonlySet<string> = new Set();

    const textOf = (node: unknown): string | undefined =>
      isRecord(node) ? context.sourceCode.getText(asNode(node)) : undefined;

    /** Reach of the nearest enclosing op body or airlock callback, or undefined outside both. */
    const reachAt = (node: NodeRecord): Reach | undefined => {
      let current = parentOf(node);
      while (current !== undefined) {
        if (isFunctionNode(current)) {
          const first = (current['params'] as readonly unknown[])[0];
          if (isOpBody(current, names)) {
            return {
              use: accessOfParam(first, 'use')?.text,
              signal: accessOfParam(first, 'signal')?.text,
            };
          }
          if (isAirlockCallback(current, names, wrappers)) {
            const name = isRecord(first) && first['type'] === 'Identifier' ? first['name'] : '';
            return { use: undefined, signal: typeof name === 'string' ? name : undefined };
          }
        }
        current = parentOf(current);
      }
      return undefined;
    };

    /** True for a call of the op context `use`, or a call given the run signal. */
    const carriesAbort = (node: unknown, reach: Reach): boolean => {
      if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
      if (reach.use !== undefined && textOf(node['callee']) === reach.use) return true;
      return (node['arguments'] as readonly unknown[]).some((argument) => {
        if (!isRecord(argument)) return false;
        if (reach.signal !== undefined && textOf(argument) === reach.signal) return true;
        return (
          argument['type'] === 'ObjectExpression' &&
          (argument['properties'] as readonly NodeRecord[]).some((property) => {
            const key = property['key'];
            return (
              property['type'] === 'Property' &&
              property['computed'] !== true &&
              isRecord(key) &&
              (key['name'] === 'signal' || key['value'] === 'signal')
            );
          })
        );
      });
    };

    /** True when the handler throws, reads the signal state or checks for an abort error. */
    const handles = (root: NodeRecord, reach: Reach): boolean =>
      someOutsideFunctions(root, (node) => {
        if (node['type'] === 'ThrowStatement') return true;
        const name = memberName(node);
        if (reach.signal !== undefined && textOf(node['object']) === reach.signal) {
          if (name === 'aborted' || name === 'throwIfAborted') return true;
        }
        if (node['type'] !== 'BinaryExpression') return false;
        const sides = [node['left'], node['right']];
        return (
          sides.some((side) => memberName(side) === 'name') &&
          sides.some((side) => isStringLiteral(side, 'AbortError'))
        );
      });

    const suggestionFor = (
      clause: NodeRecord,
      reach: Reach,
    ):
      | { readonly messageId: string; readonly fix: (fixer: Fixer) => Edit | Edit[] }
      | undefined => {
      const signal = reach.signal;
      const param = clause['param'];
      if (signal === undefined || (isRecord(param) && param['type'] !== 'Identifier')) {
        return undefined;
      }
      const name = isRecord(param) ? String(param['name']) : 'error';
      const block = clause['body'] as NodeRecord;
      const first = (block['body'] as readonly NodeRecord[])[0];
      if (first === undefined) return undefined;
      const [blockStart] = rangeOf(block);
      const [firstStart] = rangeOf(first);
      const [clauseStart] = rangeOf(clause);
      const between = context.sourceCode.text.slice(blockStart + 1, firstStart);
      const check = `if (${signal}.aborted) throw ${name};`;
      const lineBreak = between.lastIndexOf('\n');
      const insertion = lineBreak < 0 ? `${check} ` : `${check}\n${between.slice(lineBreak + 1)}`;
      return {
        messageId: 'rethrowAbort',
        fix: (fixer) => {
          const edit = fixer.insertTextBeforeRange([firstStart, firstStart], insertion);
          return isRecord(param)
            ? edit
            : [fixer.insertTextAfterRange([clauseStart, clauseStart + 5], ' (error)'), edit];
        },
      };
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
        wrappers = airlockWrappers(program, names);
      },
      CatchClause(node: Node): void {
        const clause = asRecord(node);
        const block = clause['body'];
        const owner = parentOf(clause);
        if (!isRecord(block) || (block['body'] as readonly unknown[]).length === 0) return;
        if (owner === undefined || owner['type'] !== 'TryStatement') return;
        const reach = reachAt(clause);
        if (reach === undefined) return;
        const awaits = someOutsideFunctions(owner['block'] as NodeRecord, (inner) => {
          return inner['type'] === 'AwaitExpression' && carriesAbort(inner['argument'], reach);
        });
        if (!awaits || handles(block, reach)) return;
        const suggestion = suggestionFor(clause, reach);
        context.report({
          node,
          messageId: 'abortSwallowed',
          ...(suggestion === undefined ? {} : { suggest: [suggestion] }),
        });
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const callee = call['callee'];
        const handler = (call['arguments'] as readonly NodeRecord[])[0];
        if (memberName(callee) !== 'catch' || !isRecord(callee) || handler === undefined) return;
        if (
          handler['type'] !== 'ArrowFunctionExpression' &&
          handler['type'] !== 'FunctionExpression'
        ) {
          return;
        }
        const reach = reachAt(call);
        if (reach === undefined || !carriesAbort(callee['object'], reach)) return;
        if (handles(handler['body'] as NodeRecord, reach)) return;
        context.report({
          node: asNode(callee['property'] as NodeRecord),
          messageId: 'abortSwallowed',
        });
      },
    };
  },
});
