import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames, enclosingFunction, isOpBody, accessOfParam } from '../kit/core-ops.ts';
import type { CoreNames, OpContextAccess } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { someOutsideFunctions } from './loop-checks-signal/scan.ts';

/** Options of `loop-checks-signal`. */
export interface LoopChecksSignalOptions {
  /** Also check `for...of` and `for...in` loops. */
  readonly includeForOf: boolean;
}

/** Default of `includeForOf`: those loops are bounded by their collection. */
export const DEFAULT_INCLUDE_FOR_OF = false;

/** Default options. */
export const DEFAULT_LOOP_CHECKS_SIGNAL_OPTIONS: LoopChecksSignalOptions = {
  includeForOf: DEFAULT_INCLUDE_FOR_OF,
};

/** Reports a loop in an op that never awaits and never reads the signal (stub: the visitor is empty until GREEN, T-925). */
export const loopChecksSignalRule: YagniRule = defineYagniRule({
  name: 'loop-checks-signal',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { includeForOf: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a loop in an op that cannot be interrupted by a cancel.' },
    messages: {
      loopIgnoresSignal:
        'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it. Fix: Add `signal.throwIfAborted()` in the loop body, or `await yieldNow()` in a long CPU loop.',
      throwIfAborted:
        'Check the run signal at the start of each pass. Fix: Add `<signal>.throwIfAborted();` as the first statement of the loop body.',
    },
  },
  defaultOptions: [DEFAULT_LOOP_CHECKS_SIGNAL_OPTIONS],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let includeForOf = DEFAULT_INCLUDE_FOR_OF;

    /** True when the loop awaits or reads the run signal, outside nested functions. */
    const isChecked = (loop: NodeRecord, signal: OpContextAccess | undefined): boolean =>
      someOutsideFunctions(loop, (node) => {
        if (node['type'] === 'AwaitExpression') return true;
        if (node['type'] === 'ForOfStatement' && node['await'] === true) return true;
        if (signal === undefined) return false;
        if (signal.kind === 'destructured') {
          return node['type'] === 'Identifier' && node['name'] === signal.name;
        }
        return (
          node['type'] === 'MemberExpression' &&
          context.sourceCode.getText(asNode(node)) === signal.text
        );
      });

    const suggestionFor = (
      loop: NodeRecord,
      signal: OpContextAccess,
    ): {
      readonly messageId: string;
      readonly fix: (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>;
    } => {
      const check = `${signal.text}.throwIfAborted();`;
      const text = context.sourceCode.text;
      const body = loop['body'] as NodeRecord;
      const [bodyStart, bodyEnd] = rangeOf(body) as [number, number];
      if (body['type'] !== 'BlockStatement') {
        const [loopStart] = rangeOf(loop);
        const lineStart = text.lastIndexOf('\n', loopStart - 1) + 1;
        const indent = /^[ \t]*/.exec(text.slice(lineStart, loopStart))?.[0] ?? '';
        const old = text.slice(bodyStart, bodyEnd);
        return {
          messageId: 'throwIfAborted',
          fix: (fixer) =>
            fixer.replaceTextRange(
              [bodyStart, bodyEnd],
              `{\n${indent}  ${check}\n${indent}  ${old}\n${indent}}`,
            ),
        };
      }
      const first = (body['body'] as readonly NodeRecord[])[0];
      if (first === undefined) {
        return {
          messageId: 'throwIfAborted',
          fix: (fixer) => fixer.replaceTextRange([bodyStart, bodyEnd], `{ ${check} }`),
        };
      }
      const [firstStart] = rangeOf(first);
      const between = text.slice(bodyStart + 1, firstStart);
      const lineBreak = between.lastIndexOf('\n');
      const insertion = lineBreak < 0 ? `${check} ` : `${check}\n${between.slice(lineBreak + 1)}`;
      return {
        messageId: 'throwIfAborted',
        fix: (fixer) => fixer.insertTextBeforeRange([firstStart, firstStart], insertion),
      };
    };

    const judge = (node: Node): void => {
      const loop = asRecord(node);
      const fn = enclosingFunction(loop);
      if (fn === undefined || !isOpBody(fn, names)) return;
      const first = (fn['params'] as readonly unknown[])[0];
      const signal = isRecord(first) ? accessOfParam(first, 'signal') : undefined;
      if (isChecked(loop, signal)) return;
      context.report({
        node,
        messageId: 'loopIgnoresSignal',
        ...(signal === undefined ? {} : { suggest: [suggestionFor(loop, signal)] }),
      });
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [LoopChecksSignalOptions]>(context, [
          DEFAULT_LOOP_CHECKS_SIGNAL_OPTIONS,
        ]);
        includeForOf = options.includeForOf;
      },
      Program(program: Node): void {
        names = coreNames(program);
      },
      WhileStatement: judge,
      DoWhileStatement: judge,
      ForStatement: judge,
      ForOfStatement(node: Node): void {
        if (includeForOf && asRecord(node)['await'] !== true) judge(node);
      },
      ForInStatement(node: Node): void {
        if (includeForOf) judge(node);
      },
    };
  },
});
