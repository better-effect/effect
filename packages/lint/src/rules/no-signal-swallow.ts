import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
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
import { isStringLiteral, memberName, someOutsideFunctions } from '../kit/scan.ts';
import { childOf, listOf } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

type Edit = ReturnType<Fixer['replaceTextRange']>;

interface Reach {
  readonly use: string | undefined;
  readonly signal: string | undefined;
}

function isCallbackFunction(node: NodeRecord): boolean {
  return node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression';
}

export const noSignalSwallowRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-signal-swallow',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [],
      docs: {
        description: 'Report a catch inside an op that handles an abort and never rethrows it.',
      },
      messages: messagesOf('no-signal-swallow'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      let wrappers: ReadonlySet<string> = new Set();

      const textOf = (node: unknown): string | undefined =>
        isRecord(node) ? context.sourceCode.getText(asNode(node)) : undefined;

      const reachAt = (node: NodeRecord): Reach | undefined => {
        let current = parentOf(node);
        while (current !== undefined) {
          if (isFunctionNode(current)) {
            const first = listOf(current['params'])[0];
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

      const carriesAbort = (node: unknown, reach: Reach): boolean => {
        if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
        if (reach.use !== undefined && textOf(node['callee']) === reach.use) return true;
        return listOf(node['arguments']).some((argument) => {
          if (!isRecord(argument)) return false;
          if (reach.signal !== undefined && textOf(argument) === reach.signal) return true;
          return (
            argument['type'] === 'ObjectExpression' &&
            nodesOf(argument['properties']).some((property) => {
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
        const block = childOf(clause, 'body');
        if (block === undefined) return undefined;
        const first = nodesOf(block['body'])[0];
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
          if (!isRecord(block) || listOf(block['body']).length === 0) return;
          if (owner === undefined || owner['type'] !== 'TryStatement') return;
          const reach = reachAt(clause);
          if (reach === undefined) return;
          const tried = childOf(owner, 'block');
          if (tried === undefined) return;
          const awaits = someOutsideFunctions(tried, (inner) => {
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
          const handler = nodesOf(call['arguments'])[0];
          if (memberName(callee) !== 'catch' || !isRecord(callee) || handler === undefined) return;
          if (!isCallbackFunction(handler)) return;
          const reach = reachAt(call);
          if (reach === undefined || !carriesAbort(callee['object'], reach)) return;
          const handlerBody = childOf(handler, 'body');
          const property = childOf(callee, 'property');
          if (handlerBody === undefined || property === undefined || handles(handlerBody, reach))
            return;
          context.report({
            node: asNode(property),
            messageId: 'abortSwallowed',
          });
        },
      };
    },
  }),
);
