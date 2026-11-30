import type { Context, Fixer, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  accessOfParam,
  coreMemberOf,
  coreNames,
  coreNamespaces,
  emptyParens,
  opBodyAt,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolvesToImport } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `airlockDirs` option: directory names whose files may call `run` (inbound recipes). */
export const DEFAULT_AIRLOCK_DIRS: readonly string[] = ['airlocks'];

type Edit = ReturnType<Fixer['replaceTextRange']>;

/** True when a directory of the path is named in `dirs`. */
function inDirectory(filename: string, dirs: readonly string[]): boolean {
  const parts = filename.split(/[\\/]/);
  return parts.slice(0, -1).some((part) => dirs.includes(part));
}

/** Reports `run(...)` inside an op body and suggests `use(...)`. */
export const noNestedRunRule: YagniRule = defineYagniRule({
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
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    /** The callee is the core `run`: a bare name that still resolves to the import, or a namespace member. */
    const isCoreRun = (callee: NodeRecord): boolean => {
      if (coreMemberOf(callee, names, namespaces) !== 'run') return false;
      return (
        callee['type'] !== 'Identifier' || resolvesToImport(scopeOf(callee), String(callee['name']))
      );
    };

    /** Suggestion that rewrites the awaited call to `use(sub)`, or undefined when no safe rewrite exists. */
    const suggestionOf = (
      call: NodeRecord,
      body: NodeRecord,
    ):
      | { readonly messageId: string; readonly fix: (fixer: Fixer) => Edit | Edit[] }
      | undefined => {
      const parent = parentOf(call);
      const args = call['arguments'] as readonly NodeRecord[];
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
      const params = body['params'] as readonly NodeRecord[];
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
        const parens = emptyParens(body, source);
        return parens === undefined
          ? undefined
          : {
              messageId: 'useSubAddBinding',
              fix: (fixer) => [call2(fixer), fixer.replaceTextRange(parens, '({ use })')],
            };
      }
      if (param['type'] !== 'ObjectPattern') return undefined;
      const properties = param['properties'] as readonly NodeRecord[];
      if (properties.some((property) => property['type'] === 'RestElement')) return undefined;
      const last = properties[properties.length - 1];
      const [patternStart, patternEnd] = rangeOf(param);
      return {
        messageId: 'useSubAddBinding',
        fix: (fixer) => [
          call2(fixer),
          last === undefined
            ? fixer.replaceTextRange([patternStart, patternEnd], '{ use }')
            : fixer.insertTextAfterRange(rangeOf(last) as [number, number], ', use'),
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
        names = coreNames(program);
        namespaces = coreNamespaces(program);
      },
      CallExpression(node: Node): void {
        if (exempt) return;
        const call = asRecord(node);
        const callee = call['callee'];
        if (!isRecord(callee) || !isCoreRun(callee)) return;
        const body = opBodyAt(call, names);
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
});
