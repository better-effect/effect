import type { Fixer, Node } from '@oxlint/plugins';
import { asRecord, isRecord, nodesOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { createCoreImports } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { projectRelativePath } from '../kit/generated.ts';
import { messagesOf } from '../catalogue.ts';

type Edit = ReturnType<Fixer['replaceTextRange']>;

const SOURCE_EXTENSION = Object.freeze(/\.(?:[cm]?[jt]s|[jt]sx)$/);

export function isEdgePath(path: string, edgeFiles: readonly string[]): boolean {
  const bare = path.replace(SOURCE_EXTENSION, '');
  const candidates = bare.endsWith('/index') ? [bare, bare.slice(0, -'/index'.length)] : [bare];
  return edgeFiles.some((entry) =>
    candidates.some((candidate) => candidate === entry || candidate.endsWith(`/${entry}`)),
  );
}

export function formatMs(ms: number): string {
  return String(ms).replace(/\B(?=(\d{3})+(?!\d))/g, '_');
}

function keyName(property: NodeRecord): string | undefined {
  if (property['type'] !== 'Property' || property['computed'] === true) return undefined;
  const key = property['key'];
  if (!isRecord(key)) return undefined;
  const name = key['type'] === 'Identifier' ? key['name'] : key['value'];
  return typeof name === 'string' ? name : undefined;
}

export interface RequireAbandonAfterOptions {
  readonly edgeFiles: readonly string[];
  readonly suggestMs: number;
}

export const DEFAULT_EDGE_FILES: readonly string[] = Object.freeze([
  'airlocks/lambda',
  'airlocks/workers',
  'airlocks/main',
]);

export const DEFAULT_SUGGEST_MS = 5000;

export const DEFAULT_REQUIRE_ABANDON_AFTER_OPTIONS: RequireAbandonAfterOptions = Object.freeze({
  edgeFiles: DEFAULT_EDGE_FILES,
  suggestMs: DEFAULT_SUGGEST_MS,
});

export const requireAbandonAfterRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'require-abandon-after',
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: {
            edgeFiles: { type: 'array', items: { type: 'string' } },
            suggestMs: { type: 'integer', minimum: 1 },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Require a bounded wait on every scope opened at a hard-deadline edge.',
      },
      messages: messagesOf('require-abandon-after'),
    },
    defaultOptions: [DEFAULT_REQUIRE_ABANDON_AFTER_OPTIONS],
    createOnce: (context) => {
      const core = createCoreImports(context);
      let edge = false;
      let suggestMs = DEFAULT_SUGGEST_MS;

      const addToObject = (object: NodeRecord, value: string): ((fixer: Fixer) => Edit) => {
        const text = context.sourceCode.text;
        const [start, end] = span(object);
        const properties = nodesOf(object['properties']);
        const last = properties[properties.length - 1];
        const entry = `abandonAfter: ${value}`;
        if (last === undefined)
          return (fixer) => fixer.replaceTextRange([start, end], `{ ${entry} }`);
        const [lastStart, lastEnd] = span(last);
        const comma = /^\s*,/.exec(text.slice(lastEnd, end));
        const multiline = text.slice(start, lastStart).includes('\n');
        const lineStart = text.lastIndexOf('\n', lastStart - 1) + 1;
        const indent = /^[ \t]*/.exec(text.slice(lineStart, lastStart))?.[0] ?? '';
        const at = comma === null ? lastEnd : lastEnd + comma[0].length;
        const added = multiline ? `\n${indent}${entry}` : ` ${entry}`;
        if (comma !== null) return (fixer) => fixer.insertTextAfterRange([at, at], `${added},`);
        return (fixer) => fixer.insertTextAfterRange([at, at], `,${added}`);
      };

      const planFix = (
        first: NodeRecord | undefined,
        second: NodeRecord | undefined,
        value: string,
      ): { readonly fix: ((fixer: Fixer) => Edit) | undefined } | undefined => {
        if (second === undefined) {
          if (first === undefined || first['type'] === 'SpreadElement') return { fix: undefined };
          return {
            fix: (fixer) => fixer.insertTextAfterRange(span(first), `, { abandonAfter: ${value} }`),
          };
        }
        if (second['type'] !== 'ObjectExpression') return undefined;
        const properties = nodesOf(second['properties']);
        if (properties.some((property) => keyName(property) === 'abandonAfter')) return undefined;
        if (properties.some((property) => property['type'] === 'SpreadElement')) {
          return { fix: undefined };
        }
        return { fix: addToObject(second, value) };
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [RequireAbandonAfterOptions]>(context, [
            DEFAULT_REQUIRE_ABANDON_AFTER_OPTIONS,
          ]);
          suggestMs = options.suggestMs;
          edge = isEdgePath(projectRelativePath(context.filename, context.cwd), options.edgeFiles);
        },
        Program(program: Node): void {
          core.read(program);
        },
        CallExpression(node: Node): void {
          if (!edge) return;
          const call = asRecord(node);
          if (!core.isImported(call['callee'], 'scope')) return;
          const args = nodesOf(call['arguments']);
          const plan = planFix(args[0], args[1], formatMs(suggestMs));
          if (plan === undefined) return;
          const { fix } = plan;
          context.report({
            node,
            messageId: 'missingAbandonAfter',
            ...(fix === undefined ? {} : { suggest: [{ messageId: 'addAbandonAfter', fix }] }),
          });
        },
      };
    },
  }),
);
