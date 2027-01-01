import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, parentOf, rangeOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  accessOfParam,
  createCoreImports,
  emptyParensForPattern,
  opBodyAt,
} from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { DEFAULT_EDGE_DIRS } from '../kit/edges.ts';
import { isImportedCallee } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_AIRLOCK_DIRS: readonly string[] = DEFAULT_EDGE_DIRS;

type Edit = ReturnType<Fixer['replaceTextRange']>;

function inDirectory(filename: string, dirs: readonly string[]): boolean {
  const parts = filename.split(/[\\/]/);
  return parts.slice(0, -1).some((part) => dirs.includes(part));
}

export const noNestedRunRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-nested-run',
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { airlockDirs: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report `run(...)` inside an op body; sub-ops are called with `use`.' },
      messages: messagesOf('no-nested-run'),
    },
    defaultOptions: [{ airlockDirs: DEFAULT_AIRLOCK_DIRS }],
    createOnce: (context) => {
      let exempt = false;
      const core = createCoreImports(context);

      const isCoreRun = (callee: NodeRecord): boolean =>
        core.memberOf(callee) === 'run' &&
        (callee['type'] !== 'Identifier' || isImportedCallee(context, callee));

      const suggestionOf = (
        call: NodeRecord,
        body: NodeRecord,
      ):
        | { readonly messageId: string; readonly fix: (fixer: Fixer) => Edit | Edit[] }
        | undefined => {
        const parent = parentOf(call);
        const args = nodesOf(call['arguments']);
        const first = args[0];
        if (
          parent?.['type'] !== 'AwaitExpression' ||
          first === undefined ||
          args.some((argument) => argument['type'] === 'SpreadElement')
        ) {
          return undefined;
        }
        const source = context.sourceCode.text;
        const [start, end] = rangeOf(call);
        const sub = context.sourceCode.getText(asNode(first));
        const params = nodesOf(body['params']);
        const param = params[0];
        const access = accessOfParam(param, 'use');
        if (access !== undefined) {
          return {
            messageId: 'useSub',
            fix: (fixer) => fixer.replaceTextRange([start, end], `${access.text}(${sub})`),
          };
        }
        const call2 = (fixer: Fixer): Edit => fixer.replaceTextRange([start, end], `use(${sub})`);
        if (param === undefined) {
          const parens = emptyParensForPattern(body, source);
          return parens === undefined
            ? undefined
            : {
                messageId: 'useSubAddBinding',
                fix: (fixer) => [call2(fixer), fixer.replaceTextRange(parens, '({ use })')],
              };
        }
        if (param['type'] !== 'ObjectPattern') return undefined;
        const properties = nodesOf(param['properties']);
        if (properties.some((property) => property['type'] === 'RestElement')) return undefined;
        const last = properties.at(-1);
        const [patternStart, patternEnd] = rangeOf(param);
        return {
          messageId: 'useSubAddBinding',
          fix: (fixer) => [
            call2(fixer),
            last === undefined
              ? fixer.replaceTextRange([patternStart, patternEnd], '{ use }')
              : fixer.insertTextAfterRange(span(last), ', use'),
          ],
        };
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly airlockDirs: readonly string[] }]>(
            context,
            [{ airlockDirs: DEFAULT_AIRLOCK_DIRS }],
          );
          exempt = inDirectory(context.filename, options.airlockDirs);
        },
        Program(program: Node): void {
          core.read(program);
        },
        CallExpression(node: Node): void {
          if (exempt) return;
          const call = asRecord(node);
          const callee = call['callee'];
          if (!isRecord(callee) || !isCoreRun(callee)) return;
          const body = opBodyAt(call, core.names());
          if (body === undefined) return;
          const suggestion = suggestionOf(call, body);
          context.report({
            node,
            messageId: 'nestedRun',
            ...(suggestion === undefined ? {} : { suggest: [suggestion] }),
          });
        },
      };
    },
  }),
);
