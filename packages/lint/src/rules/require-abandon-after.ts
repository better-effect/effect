import type { Context, Fixer, Node, Scope } from '@oxlint/plugins';
import { asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreMemberOf, coreNames, coreNamespaces } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { projectRelativePath } from '../kit/generated.ts';
import { resolvesToImport } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

type Edit = ReturnType<Fixer['replaceTextRange']>;

const SOURCE_EXTENSION = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** True when the project-relative path (extension and a final `index` ignored) ends with an edge entry at a segment boundary. */
export function isEdgePath(path: string, edgeFiles: readonly string[]): boolean {
  const bare = path.replace(SOURCE_EXTENSION, '');
  const candidates = bare.endsWith('/index') ? [bare, bare.slice(0, -'/index'.length)] : [bare];
  return edgeFiles.some((entry) =>
    candidates.some((candidate) => candidate === entry || candidate.endsWith(`/${entry}`)),
  );
}

/** Milliseconds as a numeric literal, with `_` thousands separators from 1000 up. */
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

/** Options of `require-abandon-after`. */
export interface RequireAbandonAfterOptions {
  /** Edge files (project-relative path without extension, matched at a segment boundary); a custom list replaces the default. */
  readonly edgeFiles: readonly string[];
  /** Milliseconds written by the suggestion. */
  readonly suggestMs: number;
}

/** Default hard-deadline edge files (Q-P3-17, LB-11). */
export const DEFAULT_EDGE_FILES: readonly string[] = [
  'airlocks/lambda',
  'airlocks/workers',
  'airlocks/main',
];

/** Default bound the suggestion writes, in milliseconds. */
export const DEFAULT_SUGGEST_MS = 5000;

/** Default options. */
export const DEFAULT_REQUIRE_ABANDON_AFTER_OPTIONS: RequireAbandonAfterOptions = {
  edgeFiles: DEFAULT_EDGE_FILES,
  suggestMs: DEFAULT_SUGGEST_MS,
};

/** Reports a `scope` at a hard-deadline edge without `abandonAfter` . */
export const requireAbandonAfterRule: YagniRule = defineYagniRule({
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
    docs: { description: 'Require a bounded wait on every scope opened at a hard-deadline edge.' },
    messages: messagesOf('require-abandon-after'),
  },
  defaultOptions: [DEFAULT_REQUIRE_ABANDON_AFTER_OPTIONS],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();
    let edge = false;
    let suggestMs = DEFAULT_SUGGEST_MS;

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    const isCoreScope = (callee: NodeRecord): boolean => {
      if (coreMemberOf(callee, names, namespaces) !== 'scope') return false;
      const root = callee['type'] === 'Identifier' ? callee : callee['object'];
      return isRecord(root) && resolvesToImport(scopeOf(root), String(root['name']));
    };

    /** Edit that adds the key to an object literal without spread; undefined for a literal that cannot be edited. */
    const addToObject = (object: NodeRecord, value: string): ((fixer: Fixer) => Edit) => {
      const text = context.sourceCode.text;
      const [start, end] = rangeOf(object) as [number, number];
      const properties = object['properties'] as readonly NodeRecord[];
      const last = properties[properties.length - 1];
      const entry = `abandonAfter: ${value}`;
      if (last === undefined)
        return (fixer) => fixer.replaceTextRange([start, end], `{ ${entry} }`);
      const [lastStart, lastEnd] = rangeOf(last) as [number, number];
      const comma = /^\s*,/.exec(text.slice(lastEnd, end));
      const multiline = text.slice(start, lastStart).includes('\n');
      const lineStart = text.lastIndexOf('\n', lastStart - 1) + 1;
      const indent = /^[ \t]*/.exec(text.slice(lineStart, lastStart))?.[0] ?? '';
      const at = comma === null ? lastEnd : lastEnd + comma[0].length;
      const added = multiline ? `\n${indent}${entry}` : ` ${entry}`;
      if (comma !== null) return (fixer) => fixer.insertTextAfterRange([at, at], `${added},`);
      return (fixer) => fixer.insertTextAfterRange([at, at], `,${added}`);
    };

    /** The fix to offer (when there is one), or undefined when the call needs no report. */
    const planFix = (
      first: NodeRecord | undefined,
      second: NodeRecord | undefined,
      value: string,
    ): { readonly fix: ((fixer: Fixer) => Edit) | undefined } | undefined => {
      if (second === undefined) {
        if (first === undefined || first['type'] === 'SpreadElement') return { fix: undefined };
        return {
          fix: (fixer) =>
            fixer.insertTextAfterRange(
              rangeOf(first) as [number, number],
              `, { abandonAfter: ${value} }`,
            ),
        };
      }
      if (second['type'] !== 'ObjectExpression') return undefined;
      const properties = second['properties'] as readonly NodeRecord[];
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
        names = coreNames(program);
        namespaces = coreNamespaces(program);
      },
      CallExpression(node: Node): void {
        if (!edge) return;
        const call = asRecord(node);
        const callee = call['callee'];
        if (!isRecord(callee) || !isCoreScope(callee)) return;
        const args = call['arguments'] as readonly NodeRecord[];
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
});
