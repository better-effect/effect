import type { Context, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, nodesOf, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { contextAccessOf, coreNames, isFunctionNode, opBodyAt } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames, isImportedCallee } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';

export const THROWING_PARSE_NAMES: readonly string[] = Object.freeze([
  'parse',
  'parseAsync',
  'parser',
]);

export const DEFAULT_PARSE_MODULES: readonly string[] = Object.freeze(['valibot']);

export interface NoThrowingParseOptions {
  readonly modules?: readonly string[];
}

interface ParseScope {
  readonly context: Context;
  readonly imports: ReadonlyMap<string, ImportedName>;
  readonly modules: readonly string[];
}

function namedParse(scope: ParseScope, callee: NodeRecord): string | undefined {
  const entry = scope.imports.get(String(callee['name']));
  return entry !== undefined &&
    scope.modules.includes(entry.source) &&
    THROWING_PARSE_NAMES.includes(entry.imported) &&
    isImportedCallee(scope.context, callee)
    ? entry.imported
    : undefined;
}

function namespaceMember(callee: NodeRecord): readonly [NodeRecord, NodeRecord] | undefined {
  const object = callee['object'];
  const property = callee['property'];
  const plain = callee['type'] === 'MemberExpression' && callee['computed'] !== true;
  return plain && isRecord(object) && object['type'] === 'Identifier' && isRecord(property)
    ? [object, property]
    : undefined;
}

function namespacedParse(scope: ParseScope, callee: NodeRecord): string | undefined {
  const parts = namespaceMember(callee);
  if (parts === undefined) return undefined;
  const [object, property] = parts;
  const entry = scope.imports.get(String(object['name']));
  return entry?.imported === '*' &&
    scope.modules.includes(entry.source) &&
    THROWING_PARSE_NAMES.includes(String(property['name'])) &&
    isImportedCallee(scope.context, callee)
    ? String(property['name'])
    : undefined;
}

function parseNameOfCallee(scope: ParseScope, callee: unknown): string | undefined {
  if (!isRecord(callee)) return undefined;
  return callee['type'] === 'Identifier'
    ? namedParse(scope, callee)
    : namespacedParse(scope, callee);
}

function plainParseArgs(call: NodeRecord): readonly [NodeRecord, NodeRecord] | undefined {
  const args = call['arguments'];
  if (!Array.isArray(args) || args.length !== 2) return undefined;
  const list = nodesOf(args);
  if (list.some((arg) => arg['type'] === 'SpreadElement')) {
    return undefined;
  }
  if (parentOf(call)?.['type'] === 'AwaitExpression') return undefined;
  const [schema, input] = list;
  return schema === undefined || input === undefined ? undefined : [schema, input];
}

const CLASS_FIELDS: ReadonlySet<string> = new Set(['PropertyDefinition', 'AccessorProperty']);

function canAwaitAt(call: NodeRecord): boolean {
  let child = call;
  let parent = parentOf(child);
  while (parent !== undefined) {
    if (isFunctionNode(parent)) return parent['async'] === true && parent['body'] === child;
    if (parent['type'] === 'StaticBlock') return false;
    if (CLASS_FIELDS.has(String(parent['type'])) && parent['value'] === child) return false;
    child = parent;
    parent = parentOf(child);
  }
  return false;
}

function decodeSuggestion(
  sourceCode: Context['sourceCode'],
  decodeLocal: string | undefined,
  call: NodeRecord,
  name: string,
  body: NodeRecord,
): ((fixer: Fixer) => ReturnType<Fixer['replaceText']>) | undefined {
  if (name !== 'parse' || decodeLocal === undefined) return undefined;
  const parts = plainParseArgs(call);
  if (parts === undefined) return undefined;
  const use = contextAccessOf(body, 'use')?.text;
  if (use === undefined || !canAwaitAt(call)) return undefined;
  const [schema, input] = parts;
  const text = `await ${use}(${decodeLocal}(${sourceCode.getText(asNode(schema))})(${sourceCode.getText(asNode(input))}))`;
  return (fixer) => fixer.replaceText(asNode(call), text);
}

export const noThrowingParseRule: YagniRule = Object.freeze(
  defineYagniRule({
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
          const parseNameOf = (callee: unknown): string | undefined =>
            parseNameOfCallee({ context, imports, modules }, callee);
          const suggestionFor = (
            call: NodeRecord,
            name: string,
            body: NodeRecord,
          ): ((fixer: Fixer) => ReturnType<Fixer['replaceText']>) | undefined =>
            decodeSuggestion(sourceCode, decodeLocal, call, name, body);
          const reportCall = (node: NodeRecord): void => {
            const name = parseNameOf(node['callee']);
            const body = name === undefined ? undefined : opBodyAt(node, opNames);
            if (name === undefined || body === undefined) return;
            const fix = suggestionFor(node, name, body);
            context.report({
              node: asNode(node),
              messageId: 'throwingParse',
              ...(fix === undefined ? {} : { suggest: [{ messageId: 'useDecode', fix }] }),
            });
          };
          const visit = (node: NodeRecord): void => {
            if (node['type'] === 'CallExpression') reportCall(node);
            for (const child of childNodes(node)) visit(child);
          };
          visit(asRecord(program));
        },
      };
    },
  }),
);
