import type { Context, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { contextAccessOf, coreNames, isFunctionNode, opBodyAt } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames, isImportedCallee } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { scopeAt, visibleVariable } from '../kit/node-guards.ts';
import { separateWords } from '../kit/separate-words.ts';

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
const TIGHT_SLOTS: ReadonlySet<string> = new Set([
  'CallExpression',
  'ClassExpression',
  'Decorator',
  'MemberExpression',
  'TaggedTemplateExpression',
  'TSInstantiationExpression',
  'TSNonNullExpression',
]);

function isSchemaValueImport(statement: NodeRecord): boolean {
  const source = statement['source'];
  return (
    statement['type'] === 'ImportDeclaration' &&
    statement['importKind'] !== 'type' &&
    isRecord(source) &&
    source['value'] === '@better-effect/schema'
  );
}

function decodeLocalOf(specifier: NodeRecord): string | undefined {
  if (specifier['type'] !== 'ImportSpecifier' || specifier['importKind'] === 'type')
    return undefined;
  const imported = specifier['imported'];
  const local = specifier['local'];
  if (!isRecord(imported) || !isRecord(local)) return undefined;
  const importedName = imported['name'] ?? imported['value'];
  const localName = local['name'];
  return importedName === 'decode' && typeof localName === 'string' ? localName : undefined;
}

function valueDecodeLocal(program: Node): string | undefined {
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return undefined;
  for (const statement of nodesOf(body)) {
    if (!isSchemaValueImport(statement)) continue;
    for (const specifier of nodesOf(statement['specifiers'])) {
      const local = decodeLocalOf(specifier);
      if (local !== undefined) return local;
    }
  }
  return undefined;
}

function seesBindings(
  sourceCode: Context['sourceCode'],
  decodeLocal: string | undefined,
  call: NodeRecord,
  body: NodeRecord,
): boolean {
  if (decodeLocal === undefined) return false;
  const access = contextAccessOf(body, 'use');
  if (access === undefined) return false;
  const bodyScope = scopeAt(sourceCode, asNode(body));
  const callScope = scopeAt(sourceCode, asNode(call));
  const moduleScope = scopeAt(sourceCode, sourceCode.ast);
  const bodyBinding = visibleVariable(bodyScope, access.name);
  return (
    bodyBinding !== undefined &&
    visibleVariable(callScope, access.name) === bodyBinding &&
    visibleVariable(callScope, decodeLocal) === visibleVariable(moduleScope, decodeLocal)
  );
}

function closesGroupingParenthesis(sourceCode: Context['sourceCode'], call: NodeRecord): boolean {
  const [, end] = rangeOf(call);
  return sourceCode.text[end] === ')';
}

function isTightChild(parent: NodeRecord, child: NodeRecord): boolean {
  const type = String(parent['type']);
  if (!TIGHT_SLOTS.has(type)) return false;
  switch (type) {
    case 'CallExpression':
      return parent['callee'] === child;
    case 'MemberExpression':
      return parent['object'] === child;
    case 'TaggedTemplateExpression':
      return parent['tag'] === child;
    case 'TSInstantiationExpression':
    case 'TSNonNullExpression':
      return parent['expression'] === child;
    case 'ClassExpression':
      return parent['superClass'] === child;
    case 'Decorator':
      return parent['expression'] === child;
    default:
      return false;
  }
}

function needsGrouping(sourceCode: Context['sourceCode'], call: NodeRecord): boolean {
  if (closesGroupingParenthesis(sourceCode, call)) return false;
  let child = call;
  let parent = parentOf(child);
  if (parent?.['type'] === 'ChainExpression' && parent['expression'] === child) {
    child = parent;
    parent = parentOf(child);
  }
  return (
    (parent !== undefined && isTightChild(parent, child)) ||
    (parent?.['type'] === 'BinaryExpression' &&
      parent['operator'] === '**' &&
      parent['left'] === child)
  );
}

function joinsPreviousStatement(sourceCode: Context['sourceCode'], call: NodeRecord): boolean {
  let expression = call;
  let parent = parentOf(expression);
  while (parent !== undefined && parent['type'] !== 'ExpressionStatement') {
    if (
      ![
        'ChainExpression',
        'MemberExpression',
        'TSInstantiationExpression',
        'TSNonNullExpression',
      ].includes(String(parent['type']))
    )
      return false;
    expression = parent;
    parent = parentOf(expression);
  }
  if (parent?.['type'] !== 'ExpressionStatement' || parent['expression'] !== expression)
    return false;
  if (rangeOf(expression)[0] !== rangeOf(call)[0]) return false;
  const token = sourceCode.getTokenBefore(asNode(call));
  return token !== null && token.value !== ';' && token.value !== '{';
}

function argumentText(sourceCode: Context['sourceCode'], argument: NodeRecord): string {
  const text = sourceCode.getText(asNode(argument));
  return argument['type'] === 'SequenceExpression' ? `(${text})` : text;
}

function placedValue(
  sourceCode: Context['sourceCode'],
  call: NodeRecord,
  value: string,
): string | undefined {
  if (joinsPreviousStatement(sourceCode, call)) return undefined;
  const placed = needsGrouping(sourceCode, call) ? `(${value})` : value;
  return separateWords(sourceCode.text, [{ range: rangeOf(call), text: placed }])[0]?.text;
}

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
  if (
    use === undefined ||
    !canAwaitAt(call) ||
    !seesBindings(sourceCode, decodeLocal, call, body)
  ) {
    return undefined;
  }
  const [schema, input] = parts;
  const value = placedValue(
    sourceCode,
    call,
    `await ${use}(${decodeLocal}(${argumentText(sourceCode, schema)})(${argumentText(sourceCode, input)}))`,
  );
  if (value === undefined) return undefined;
  const text = value;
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
          const decodeLocal = valueDecodeLocal(program);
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
