import type { Node, SourceCode, Variable } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import {
  asNode,
  asRecord,
  descendantsInOrder,
  enclosing,
  isRecord,
  parentOf,
  rootIdentifier,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { variableNamed } from '../kit/imports.ts';
import { isTypeOnlyNamespace } from '../kit/namespace-visibility.ts';
import { listOf, referenceTo, scopeAt } from '../kit/node-guards.ts';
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
    'TSParameterProperty',
  ]),
);

const PATTERN_LINKS: ReadonlySet<string> = Object.freeze(
  new Set(['ObjectPattern', 'ArrayPattern', 'RestElement', 'AssignmentPattern', 'Property']),
);

const BINDING_HOLDERS: ReadonlySet<string> = Object.freeze(
  new Set(['VariableDeclarator', 'TSParameterProperty', 'CatchClause']),
);

const DOC_LINE_PREFIX = Object.freeze(/^[ \t]*\*? ?/m);

const FENCED_CODE = Object.freeze(
  /^[ \t]*(`{3,}(?=[^`\n]*$)|~{3,})[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))/m,
);

const INLINE_CODE = Object.freeze(/(?<!`)(`+)(?!`)(?:(?!\n[ \t]*[@\n])[\s\S])*?(?<!`)\1(?!`)/);

const DEPRECATED_TAG = Object.freeze(/(?:^|[\s*])@deprecated(?![\w-])/);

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

function valueVariableOf(
  sourceCode: SourceCode,
  name: NodeRecord | undefined,
): Variable | undefined {
  const resolved = referenceTo(name, scopeAt(sourceCode, name))?.resolved;
  return variableNamed(resolved?.scope ?? null, String(name?.['name']), bindsValue);
}

function isHidden(sourceCode: SourceCode, value: NodeRecord): boolean {
  return valueVariableOf(sourceCode, countName(value)) !== undefined;
}

function isImported(sourceCode: SourceCode, callee: unknown): boolean {
  const variable = valueVariableOf(sourceCode, rootIdentifier(callee));
  return variable?.defs.some((definition) => definition.type === 'ImportBinding') === true;
}

function retryCallsOf(sourceCode: SourceCode, program: Node): readonly NodeRecord[] {
  const names = betterEffectNames(program);
  const namespaces = betterEffectNamespaces(program);
  return descendantsInOrder(asRecord(program)).filter(
    (node) =>
      node['type'] === 'CallExpression' &&
      beCallee(node['callee'], names, namespaces)?.name === 'retry' &&
      isImported(sourceCode, node['callee']),
  );
}

function endlessTimesOf(sourceCode: SourceCode, call: NodeRecord): NodeRecord | undefined {
  const options = optionsArgument(call, 1);
  const times = typeof options === 'string' ? undefined : objectProperty(options, RETRY_COUNT_KEY);
  const value = times?.['value'];
  if (!isRecord(value) || numericValue(value) !== Infinity) return undefined;
  return isHidden(sourceCode, value) ? undefined : times;
}

function isParameter(node: NodeRecord): boolean {
  return listOf(parentOf(node)?.['params']).includes(node);
}

function isBinding(node: NodeRecord): boolean {
  let current = node;
  let holder = parentOf(current);
  while (holder !== undefined && PATTERN_LINKS.has(String(holder['type']))) {
    current = holder;
    holder = parentOf(current);
  }
  return isParameter(current) || BINDING_HOLDERS.has(String(holder?.['type']));
}

function canBeMarked(node: NodeRecord): boolean {
  const type = String(node['type']);
  if (type === 'ObjectPattern' || type === 'ArrayPattern' || type === 'RestElement') {
    return isParameter(node);
  }
  if (type === 'AssignmentPattern') return isBinding(node);
  if (type === 'Property') return parentOf(node)?.['type'] !== 'ObjectPattern' || isBinding(node);
  return DECLARATION_TYPES.has(type);
}

function hasDeprecatedTag(comment: string): boolean {
  const prose = comment
    .replaceAll(new RegExp(DOC_LINE_PREFIX, 'gm'), '')
    .replaceAll(new RegExp(FENCED_CODE, 'gm'), '')
    .replaceAll(new RegExp(INLINE_CODE, 'g'), '_');
  return DEPRECATED_TAG.test(prose);
}

function isInDeprecatedCode(sourceCode: SourceCode, call: NodeRecord): boolean {
  const marked = enclosing(
    call,
    (ancestor) =>
      canBeMarked(ancestor) &&
      sourceCode
        .getCommentsBefore(asNode(ancestor))
        .some((comment) => isDocBlock(comment) && hasDeprecatedTag(comment.value)),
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
        for (const call of retryCallsOf(sourceCode, program)) {
          const times = endlessTimesOf(sourceCode, call);
          if (times !== undefined && !isInDeprecatedCode(sourceCode, call)) {
            context.report({ node: asNode(times), messageId: 'unboundedRetry' });
          }
        }
      },
    }),
  }),
);
