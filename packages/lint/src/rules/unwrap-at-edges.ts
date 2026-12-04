import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import {
  airlockWrappers,
  coreExportOf,
  coreNames,
  isAirlockCallback,
  isFunctionNode,
  isOpBody,
  opContextAt,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { DEFAULT_EDGE_DIRS, isEdgeFile } from '../kit/edges.ts';
import { isTestFile } from '../kit/test-file.ts';
import { messagesOf } from '../catalogue.ts';

/** Options of `unwrap-at-edges`. */
export interface UnwrapAtEdgesOptions {
  /** Directory names whose files are edge modules. */
  readonly edgeDirs: readonly string[];
}

/** Default options. */
export const DEFAULT_UNWRAP_AT_EDGES_OPTIONS: UnwrapAtEdgesOptions = Object.freeze({
  edgeDirs: DEFAULT_EDGE_DIRS,
});

/** Reports `unwrap` inside an op body or airlock callback outside an edge module. */
export const unwrapAtEdgesRule: YagniRule = defineYagniRule({
  name: 'unwrap-at-edges',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: {
          edgeDirs: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report unwrap inside an op body instead of at an edge.' },
    messages: messagesOf('unwrap-at-edges'),
  },
  defaultOptions: [DEFAULT_UNWRAP_AT_EDGES_OPTIONS],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let wrappers: ReadonlySet<string> = new Set();
    let exempt = false;

    /** The call sits inside an op body or an airlock callback, at any depth. */
    const insideOpOrAirlock = (call: NodeRecord): boolean => {
      let current = call['parent'];
      while (isRecord(current)) {
        if (
          isFunctionNode(current) &&
          (isOpBody(current, names) || isAirlockCallback(current, names, wrappers))
        ) {
          return true;
        }
        current = current['parent'];
      }
      return false;
    };

    /** `unwrap(await run(x, ...))` inside an op body: the node of `x`. */
    const awaitedRunTarget = (call: NodeRecord): NodeRecord | undefined => {
      const args = call['arguments'];
      const arg: unknown = Array.isArray(args) ? args[0] : undefined;
      if (!isRecord(arg) || arg['type'] !== 'AwaitExpression') return undefined;
      const inner = arg['argument'];
      if (!isRecord(inner) || inner['type'] !== 'CallExpression') return undefined;
      if (coreExportOf(inner['callee'], names) !== 'run') return undefined;
      const innerArgs = inner['arguments'];
      const target: unknown = Array.isArray(innerArgs) ? innerArgs[0] : undefined;
      return isRecord(target) && target['type'] !== 'SpreadElement' ? target : undefined;
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [UnwrapAtEdgesOptions]>(context, [
          DEFAULT_UNWRAP_AT_EDGES_OPTIONS,
        ]);
        const filename = context.filename;
        exempt = isTestFile(filename) || isEdgeFile(filename, context.cwd, options.edgeDirs);
      },
      Program(program: Node): void {
        names = coreNames(program);
        wrappers = airlockWrappers(program, names);
      },
      CallExpression(node: Node): void {
        if (exempt) return;
        const call = asRecord(node);
        if (coreExportOf(call['callee'], names) !== 'unwrap') return;
        if (!insideOpOrAirlock(call)) return;
        const target = awaitedRunTarget(call);
        const access = target === undefined ? undefined : opContextAt(call, names);
        if (target === undefined || access === undefined) {
          context.report({ node, messageId: 'unwrapInOp' });
          return;
        }
        const [start, end] = rangeOf(target);
        const sub = context.sourceCode.text.slice(start, end);
        const [callStart, callEnd] = rangeOf(call);
        context.report({
          node,
          messageId: 'unwrapInOp',
          suggest: [
            {
              messageId: 'useUse',
              fix: (fixer) =>
                fixer.replaceTextRange([callStart, callEnd], `await ${access.text}(${sub})`),
            },
          ],
        });
      },
    };
  },
});
