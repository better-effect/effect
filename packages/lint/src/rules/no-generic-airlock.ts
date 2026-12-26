import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Context, Node } from '@oxlint/plugins';
import { causeOf, panic } from '@better-effect/kernel';
import { findBorder } from '../airlocks/border-search.ts';
import { messagesOf } from '../catalogue.ts';
import { BORDER_DOOR_OPTIONS_SCHEMA, isInBorder } from '../kit/airlock-border.ts';
import {
  asNode,
  asRecord,
  descendantNodes,
  firstOf,
  identifierName,
  isRecord,
  nodesOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { isFunctionNode } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { exportCallees } from '../kit/export-calls.ts';
import { exportedCandidates } from '../kit/exported-functions.ts';
import { scopeOf } from '../kit/imports.ts';
import { visibleVariable } from '../kit/node-guards.ts';
import { identifierMemberName, returnedExpressions } from '../kit/scan.ts';
import { DEFAULT_AIRLOCK_DIRS, DEFAULT_AIRLOCK_MODULES } from './airlock-at-edges.ts';

const RULE_NAME = 'no-generic-airlock';
const ANONYMOUS = 'function';
const DEFAULTS = Object.freeze({
  airlockDirs: DEFAULT_AIRLOCK_DIRS,
  airlockModules: DEFAULT_AIRLOCK_MODULES,
});
const ERASED: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSInstantiationExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
]);

interface Reading {
  readonly context: Context;
  readonly isAirlock: (callee: unknown) => boolean;
  readonly isAirlockSync: (callee: unknown) => boolean;
}

function bare(value: unknown): NodeRecord | undefined {
  if (!isRecord(value)) return undefined;
  return ERASED.has(String(value['type'])) ? bare(value['expression']) : value;
}

function definitionOf(
  context: Context,
  identifier: NodeRecord,
): { readonly kind: string; readonly node: NodeRecord } | undefined {
  const name = identifierName(identifier);
  if (name === undefined) return undefined;
  const found: unknown = visibleVariable(scopeOf(context, identifier), name)?.defs[0];
  if (!isRecord(found) || !isRecord(found['node'])) return undefined;
  return { kind: String(found['type']), node: found['node'] };
}

function initOf(context: Context, identifier: NodeRecord): NodeRecord | undefined {
  const definition = definitionOf(context, identifier);
  return definition?.kind === 'Variable' ? bare(definition.node['init']) : undefined;
}

function localFunction(context: Context, callee: NodeRecord): NodeRecord | undefined {
  const definition = definitionOf(context, callee);
  if (definition?.kind === 'FunctionName') return definition.node;
  const init = initOf(context, callee);
  return init !== undefined && isFunctionNode(init) ? init : undefined;
}

function isDoorCall(reading: Reading, call: NodeRecord, open: ReadonlySet<NodeRecord>): boolean {
  if (reading.isAirlock(call['callee'])) return true;
  const callee = bare(call['callee']);
  if (callee === undefined) return false;
  if (identifierMemberName(callee) === 'freeze') {
    return holdsDoor(reading, firstOf(call['arguments']), open);
  }
  const made = localFunction(reading.context, callee);
  return (
    made !== undefined && returnedExpressions(made).some((inner) => holdsDoor(reading, inner, open))
  );
}

function holdsDoor(reading: Reading, value: unknown, open: ReadonlySet<NodeRecord>): boolean {
  const node = bare(value);
  if (node === undefined || open.has(node)) return false;
  const seen = new Set([...open, node]);
  if (node['type'] === 'Identifier') {
    return holdsDoor(reading, initOf(reading.context, node), seen);
  }
  return node['type'] === 'CallExpression' && isDoorCall(reading, node, seen);
}

function parameterName(context: Context, fn: NodeRecord, value: unknown): string | undefined {
  const node = bare(value);
  const definition = node === undefined ? undefined : definitionOf(context, node);
  return definition?.kind === 'Parameter' && definition.node === fn
    ? identifierName(node)
    : undefined;
}

function soleResult(body: NodeRecord | undefined): NodeRecord | undefined {
  if (body?.['type'] !== 'BlockStatement') return body;
  const statements = nodesOf(body['body']);
  const [only] = statements;
  return statements.length === 1 ? bare(only?.['argument'] ?? only?.['expression']) : undefined;
}

function onlyCall(fn: NodeRecord): NodeRecord | undefined {
  const result = soleResult(bare(fn['body']));
  const called = result?.['type'] === 'AwaitExpression' ? bare(result['argument']) : result;
  return called?.['type'] === 'CallExpression' ? called : undefined;
}

function callbackName(context: Context, fn: NodeRecord, argument: unknown): string | undefined {
  const node = bare(argument);
  if (node === undefined || !isFunctionNode(node)) return parameterName(context, fn, node);
  const call = onlyCall(node);
  const plain = nodesOf(call?.['arguments']).every(
    (passed) => parameterName(context, node, passed) !== undefined,
  );
  return plain ? parameterName(context, fn, call?.['callee']) : undefined;
}

function genericDoor(reading: Reading, fn: NodeRecord): string | undefined {
  for (const node of descendantNodes(fn)) {
    if (node['type'] !== 'CallExpression') continue;
    const callee = node['callee'];
    if (!reading.isAirlockSync(callee) && !holdsDoor(reading, callee, new Set())) continue;
    const name = callbackName(reading.context, fn, firstOf(node['arguments']));
    if (name !== undefined) return name;
  }
  return undefined;
}

function noGenericAirlock(): YagniRule {
  const rule = defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [BORDER_DOOR_OPTIONS_SCHEMA],
      docs: {
        description:
          'Report an exported border function that runs any callback through an airlock.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULTS],
    createOnce: (context) => ({
      Program(program: Node): void {
        const [options] = readOptions<readonly [typeof DEFAULTS]>(context, [DEFAULTS]);
        const found = findBorder(context.filename, context.cwd, options.airlockDirs);
        const border = found.kind === 'ok' ? found.value : panic(causeOf(found));
        if (!isInBorder(context.filename, context.cwd, border)) return;
        const door = (name: string): ((callee: unknown) => boolean) =>
          exportCallees(context, program, { name, modules: options.airlockModules });
        const reading = { context, isAirlock: door('airlock'), isAirlockSync: door('airlockSync') };
        for (const { fn, at } of exportedCandidates(nodesOf(asRecord(program)['body']))) {
          const callback = genericDoor(reading, fn);
          if (callback === undefined) continue;
          const data = { fn: identifierName(at) ?? ANONYMOUS, callback };
          context.report({ node: asNode(at), messageId: 'genericAirlock', data });
        }
      },
    }),
  });
  eslintCompatPlugin({ meta: { name: RULE_NAME }, rules: { [RULE_NAME]: rule } });
  return rule;
}

export const noGenericAirlockRule: YagniRule = Object.freeze(noGenericAirlock());
