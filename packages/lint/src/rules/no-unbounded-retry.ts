import type { Node, SourceCode, Variable } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, enclosing, isRecord, rootIdentifier } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { importedCallsOf } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { variableNamed } from '../kit/imports.ts';
import { isTypeOnlyNamespace } from '../kit/namespace-visibility.ts';
import { referenceTo, scopeAt } from '../kit/node-guards.ts';
import { numericValue, objectProperty, optionsArgument } from '../kit/options.ts';
import { isDocBlock } from './no-comments/doc-shape.ts';

export const RETRY_COUNT_KEY = 'times';

const TYPE_DEFINITION = 'Type';

const NAMESPACE_DEFINITION = 'TSModuleName';

const DECLARATION_TYPES: ReadonlySet<string> = Object.freeze(
  new Set([
    'ExportDefaultDeclaration',
    'ExportNamedDeclaration',
    'TSExportAssignment',
    'FunctionDeclaration',
    'VariableDeclaration',
    'VariableDeclarator',
    'ClassDeclaration',
    'TSModuleDeclaration',
    'TSEnumDeclaration',
    'TSEnumMember',
    'MethodDefinition',
    'PropertyDefinition',
    'AccessorProperty',
    'Property',
    'AssignmentPattern',
    'TSParameterProperty',
  ]),
);

const DEPRECATED_TAG = Object.freeze(/[\s*]@deprecated(?![\w-])/);

function bindsValue(variable: Variable): boolean {
  return variable.defs.some((definition) => {
    const kind: string = definition.type;
    if (kind !== NAMESPACE_DEFINITION) return kind !== TYPE_DEFINITION;
    return !(isRecord(definition.node) && isTypeOnlyNamespace(definition.node));
  });
}

function countName(value: NodeRecord): NodeRecord | undefined {
  let operand: unknown = value;
  while (isRecord(operand) && operand['type'] === 'UnaryExpression') operand = operand['argument'];
  return rootIdentifier(operand);
}

function isHidden(sourceCode: SourceCode, value: NodeRecord): boolean {
  const name = countName(value);
  const resolved = referenceTo(name, scopeAt(sourceCode, name))?.resolved;
  return variableNamed(resolved?.scope ?? null, String(name?.['name']), bindsValue) !== undefined;
}

function endlessTimesOf(sourceCode: SourceCode, call: NodeRecord): NodeRecord | undefined {
  const options = optionsArgument(call, 1);
  const times = typeof options === 'string' ? undefined : objectProperty(options, RETRY_COUNT_KEY);
  const value = times?.['value'];
  if (!isRecord(value) || numericValue(value) !== Infinity) return undefined;
  return isHidden(sourceCode, value) ? undefined : times;
}

function isInDeprecatedCode(sourceCode: SourceCode, call: NodeRecord): boolean {
  const marked = enclosing(
    call,
    (ancestor) =>
      DECLARATION_TYPES.has(String(ancestor['type'])) &&
      sourceCode
        .getCommentsBefore(asNode(ancestor))
        .some((comment) => isDocBlock(comment) && DEPRECATED_TAG.test(comment.value)),
  );
  return marked !== undefined;
}

export const noUnboundedRetryRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unbounded-retry',
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Report a retry with times: Infinity outside deprecated code.' },
      messages: messagesOf('no-unbounded-retry'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(program: Node): void {
        const { sourceCode } = context;
        for (const call of importedCallsOf(context, program, 'retry')) {
          const times = endlessTimesOf(sourceCode, call);
          if (times !== undefined && !isInDeprecatedCode(sourceCode, call)) {
            context.report({ node: asNode(times), messageId: 'unboundedRetry' });
          }
        }
      },
    }),
  }),
);
