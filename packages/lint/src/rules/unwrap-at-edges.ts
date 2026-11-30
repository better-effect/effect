import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord } from '../kit/ast.ts';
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
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { DEFAULT_EDGE_DIRS, isEdgeFile } from '../kit/edges.ts';
import { isTestFile } from '../kit/test-file.ts';

/** Options of `unwrap-at-edges`. */
export interface UnwrapAtEdgesOptions {
  /** Directory names whose files are edge modules. */
  readonly edgeDirs: readonly string[];
}

/** Default options. */
export const DEFAULT_UNWRAP_AT_EDGES_OPTIONS: UnwrapAtEdgesOptions = {
  edgeDirs: DEFAULT_EDGE_DIRS,
};

/** Reports `unwrap` inside an op body or airlock callback outside an edge module. */
export const unwrapAtEdgesRule: YagniRule = defineYagniRule({
  name: 'unwrap-at-edges',
  meta: {
    type: 'problem',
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
    messages: {
      unwrapInOp:
        '`unwrap` throws the failure as an error, and inside an op that throw becomes a defect instead of a typed failure. Fix: keep `unwrap` for edges such as handlers, scripts and the `airlocks` directory, and let an op pass the failure on with `use`.',
    },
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
        if (insideOpOrAirlock(call)) context.report({ node, messageId: 'unwrapInOp' });
      },
    };
  },
});
