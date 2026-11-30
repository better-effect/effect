import type { Context, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { contextAccessOf, coreNames, opBodyAt } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames, resolvesToImport } from '../kit/imports.ts';

/** Exported names of a schema module that throw on bad input. */
export const THROWING_PARSE_NAMES: readonly string[] = ['parse', 'parseAsync', 'parser'];

/** Modules whose throwing parse functions are reported. */
export const DEFAULT_PARSE_MODULES: readonly string[] = ['valibot'];

/** Options of `no-throwing-parse`. */
export interface NoThrowingParseOptions {
  /** Module names whose parse exports are reported; a custom list replaces the default. */
  readonly modules?: readonly string[];
}

/** Reports a throwing schema parse inside an op body . */
export const noThrowingParseRule: YagniRule = defineYagniRule({
  name: 'no-throwing-parse',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { modules: { type: 'array', items: { type: 'string', minLength: 1 } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a schema parse that throws inside an op body.' },
    messages: {
      throwingParse:
        '`v.parse` throws, so bad input becomes a defect. Fix: Use `await use(decode(schema)(input))` to get a typed `ParseError`',
      useDecode:
        'A typed `ParseError` replaces the thrown library error. Fix: Use `await use(decode(schema)(input))`',
    },
  },
  defaultOptions: [{ modules: DEFAULT_PARSE_MODULES }],
  createOnce: (context) => {
    let modules: readonly string[] = DEFAULT_PARSE_MODULES;
    return {
      before(): void {
        const [options] = readOptions<readonly [NoThrowingParseOptions]>(context, [
          { modules: DEFAULT_PARSE_MODULES },
        ]);
        modules = options.modules ?? DEFAULT_PARSE_MODULES;
      },
      Program(program: Node): void {
        const opNames = coreNames(program);
        const imports = importedNames(program);
        const sourceCode = context.sourceCode;
        const decodeLocal = [...imports].find(
          ([, entry]) => entry.source === '@better-effect/schema' && entry.imported === 'decode',
        )?.[0];
        const scopeOf = (node: NodeRecord): ReturnType<Context['sourceCode']['getScope']> =>
          sourceCode.getScope(asNode(node) as Parameters<Context['sourceCode']['getScope']>[0]);
        /** Exported parse name the callee reaches in a listed module, or undefined. */
        const parseNameOf = (callee: unknown): string | undefined => {
          if (!isRecord(callee)) return undefined;
          if (callee['type'] === 'Identifier') {
            const entry = imports.get(String(callee['name']));
            return entry !== undefined &&
              modules.includes(entry.source) &&
              THROWING_PARSE_NAMES.includes(entry.imported) &&
              resolvesToImport(scopeOf(callee), String(callee['name']))
              ? entry.imported
              : undefined;
          }
          const object = callee['object'];
          const property = callee['property'];
          if (
            callee['type'] !== 'MemberExpression' ||
            callee['computed'] === true ||
            !isRecord(object) ||
            object['type'] !== 'Identifier' ||
            !isRecord(property)
          ) {
            return undefined;
          }
          const entry = imports.get(String(object['name']));
          return entry !== undefined &&
            entry.imported === '*' &&
            modules.includes(entry.source) &&
            THROWING_PARSE_NAMES.includes(String(property['name'])) &&
            resolvesToImport(scopeOf(callee), String(object['name']))
            ? String(property['name'])
            : undefined;
        };
        const suggestionFor = (
          call: NodeRecord,
          name: string,
          body: NodeRecord,
        ): ((fixer: Fixer) => ReturnType<Fixer['replaceText']>) | undefined => {
          const args = call['arguments'];
          if (name !== 'parse' || decodeLocal === undefined) return undefined;
          if (!Array.isArray(args) || args.length !== 2) return undefined;
          if ((args as readonly NodeRecord[]).some((arg) => arg['type'] === 'SpreadElement')) {
            return undefined;
          }
          const parent = parentOf(call);
          if (parent?.['type'] === 'AwaitExpression') return undefined;
          const use = contextAccessOf(body, 'use')?.text;
          if (use === undefined) return undefined;
          const [schema, input] = args as readonly NodeRecord[];
          if (schema === undefined || input === undefined) return undefined;
          const text = `await ${use}(${decodeLocal}(${sourceCode.getText(asNode(schema))})(${sourceCode.getText(asNode(input))}))`;
          return (fixer) => fixer.replaceText(asNode(call), text);
        };
        const visit = (node: NodeRecord): void => {
          if (node['type'] === 'CallExpression') {
            const name = parseNameOf(node['callee']);
            const body = name === undefined ? undefined : opBodyAt(node, opNames);
            if (name !== undefined && body !== undefined) {
              const fix = suggestionFor(node, name, body);
              context.report({
                node: asNode(node),
                messageId: 'throwingParse',
                ...(fix === undefined ? {} : { suggest: [{ messageId: 'useDecode', fix }] }),
              });
            }
          }
          for (const child of childNodes(node)) visit(child);
        };
        visit(asRecord(program));
      },
    };
  },
});
