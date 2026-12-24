import type { Context, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  descendantNodes,
  firstOf,
  identifierName,
  isRecord,
  nameOrValueOf,
  parentOf,
  rootIdentifier,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { enclosingFunction, isAirlockConstant } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { DEFAULT_EDGE_DIRS, isEdgeFile, isEdgeImport } from '../kit/edges.ts';
import { exportCallees } from '../kit/export-calls.ts';
import { projectRelativePath } from '../kit/generated.ts';
import { importedNames, resolvesToImport, scopeOf, variableNamed } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { isPureNodeCall } from '../kit/pure-node.ts';
import { isTestFile } from '../kit/test-file.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';

const RULE_NAME = 'no-io-outside-op';

const OP_SUFFIX = 'Op';

const FETCH_GLOBAL = 'fetch';

const NODE_PREFIX = 'node:';

const ANONYMOUS_FUNCTION = 'the function';

const OWN_SPECIFIER = Object.freeze(/^(?:\.{1,2}(?:\/|$)|[#~]|@better-effect\/)/);

const MEMBER_HOLDERS: ReadonlySet<string> = new Set(['MethodDefinition', 'Property']);

type Predicate = (callee: unknown) => boolean;

interface Reading {
  readonly context: Context;
  readonly imports: ReadonlyMap<string, ImportedName>;
  readonly isDoor: Predicate;
  readonly isSync: Predicate;
  readonly isOp: Predicate;
}

function isOutOfScope(context: Context): boolean {
  const path = projectRelativePath(context.filename, context.cwd);
  return isTestFile(path) || isEdgeFile(context.filename, context.cwd, DEFAULT_EDGE_DIRS);
}

function readFile(context: Context, program: Node): Reading {
  const predicateOf = (name: string): Predicate =>
    exportCallees(context, program, { name, modules: [] });
  return {
    context,
    imports: importedNames(program),
    isDoor: predicateOf('airlock'),
    isSync: predicateOf('airlockSync'),
    isOp: predicateOf('op'),
  };
}

function importOf(reading: Reading, identifier: NodeRecord): ImportedName | undefined {
  const name = String(identifier['name']);
  const entry = reading.imports.get(name);
  const scope = scopeOf(reading.context, identifier);
  return entry !== undefined && resolvesToImport(scope, name) ? entry : undefined;
}

function isGlobalFetch(reading: Reading, identifier: NodeRecord): boolean {
  if (identifier['name'] !== FETCH_GLOBAL) return false;
  const variable = variableNamed(scopeOf(reading.context, identifier), FETCH_GLOBAL);
  return variable === undefined || variable.defs.length === 0;
}

function isIoSource(source: string): boolean {
  if (source.startsWith(NODE_PREFIX)) return !isPureNodeCall('', source);
  return !OWN_SPECIFIER.test(source);
}

function isIoCall(reading: Reading, call: NodeRecord): boolean {
  if (call['type'] !== 'CallExpression') return false;
  const root = rootIdentifier(call['callee']);
  if (root === undefined) return false;
  if (isGlobalFetch(reading, root)) return true;
  const entry = importOf(reading, root);
  return entry !== undefined && isIoSource(entry.source);
}

function callsIo(reading: Reading, call: NodeRecord): boolean {
  const callback = firstOf(call['arguments']);
  return isRecord(callback) && descendantNodes(callback).some((node) => isIoCall(reading, node));
}

function isEdgeCall(reading: Reading, callee: NodeRecord): boolean {
  const entry = importOf(reading, callee);
  if (entry === undefined || entry.imported === '*') return false;
  if (!isEdgeImport(entry.source, DEFAULT_EDGE_DIRS)) return false;
  const exported = entry.imported === 'default' ? String(callee['name']) : entry.imported;
  return !exported.endsWith(OP_SUFFIX);
}

function isDoorCall(reading: Reading, callee: NodeRecord): boolean {
  return (
    reading.isDoor(callee) || isAirlockConstant(reading.context.sourceCode, callee, reading.isDoor)
  );
}

const KIND_FIELD = 'kind';

const UNWRAP_NAME = 'unwrap';

function readsKind(node: NodeRecord, name: string): boolean {
  return (
    node['type'] === 'MemberExpression' &&
    node['computed'] !== true &&
    identifierName(node['object']) === name &&
    identifierName(node['property']) === KIND_FIELD
  );
}

function unwrapsName(node: NodeRecord, name: string): boolean {
  if (node['type'] !== 'CallExpression' || identifierName(node['callee']) !== UNWRAP_NAME) {
    return false;
  }
  const argument = firstOf(node['arguments']);
  return isRecord(argument) && identifierName(argument) === name;
}

function isBranchedOnKind(call: NodeRecord): boolean {
  const holder = parentOf(call);
  if (holder === undefined) return false;
  if (holder['type'] === 'MemberExpression' && holder['object'] === call) {
    return identifierName(holder['property']) === KIND_FIELD && holder['computed'] !== true;
  }
  if (holder['type'] !== 'VariableDeclarator' || holder['init'] !== call) return false;
  const name = identifierName(holder['id']);
  const scope = enclosingFunction(call);
  if (name === undefined || scope === undefined) return false;
  const inside = descendantNodes(scope);
  return (
    inside.some((node) => readsKind(node, name)) && !inside.some((node) => unwrapsName(node, name))
  );
}

function isReportedCall(reading: Reading, call: NodeRecord, callee: NodeRecord): boolean {
  if (isDoorCall(reading, callee)) return true;
  if (reading.isSync(callee)) return callsIo(reading, call);
  return isEdgeCall(reading, callee) && !isBranchedOnKind(call);
}

function callWithFirstArgument(fn: NodeRecord): NodeRecord | undefined {
  const call = parentOf(fn);
  const isFirst = call?.['type'] === 'CallExpression' && firstOf(call['arguments']) === fn;
  return isFirst ? call : undefined;
}

function isOpBody(reading: Reading, fn: NodeRecord): boolean {
  const callee = callWithFirstArgument(fn)?.['callee'];
  return isRecord(callee) && callee['type'] === 'CallExpression' && reading.isOp(callee['callee']);
}

function isAirlockCallback(reading: Reading, fn: NodeRecord): boolean {
  const callee = callWithFirstArgument(fn)?.['callee'];
  if (!isRecord(callee)) return false;
  if (callee['type'] === 'Identifier') {
    return isAirlockConstant(reading.context.sourceCode, callee, reading.isDoor);
  }
  return callee['type'] === 'CallExpression' && reading.isDoor(callee['callee']);
}

function plainFunctionAt(reading: Reading, call: NodeRecord): NodeRecord | undefined {
  const nearest = enclosingFunction(call);
  let current = nearest;
  while (current !== undefined) {
    if (isOpBody(reading, current) || isAirlockCallback(reading, current)) return undefined;
    current = enclosingFunction(current);
  }
  return nearest;
}

function declaredName(fn: NodeRecord): string | undefined {
  const own = identifierName(fn['id']);
  if (own !== undefined) return own;
  const holder = parentOf(fn);
  return holder?.['type'] === 'VariableDeclarator' && holder['init'] === fn
    ? identifierName(holder['id'])
    : undefined;
}

function memberName(fn: NodeRecord): string | undefined {
  const holder = parentOf(fn);
  if (holder === undefined || !MEMBER_HOLDERS.has(String(holder['type']))) return undefined;
  return holder['value'] === fn && holder['computed'] !== true
    ? nameOrValueOf(holder['key'])
    : undefined;
}

function functionName(fn: NodeRecord): string {
  return declaredName(fn) ?? memberName(fn) ?? ANONYMOUS_FUNCTION;
}

function check(reading: Reading, call: NodeRecord): void {
  const callee = call['callee'];
  const name = identifierName(callee);
  if (!isRecord(callee) || name === undefined || !isReportedCall(reading, call, callee)) return;
  const fn = plainFunctionAt(reading, call);
  if (fn === undefined) return;
  reading.context.report({
    node: asNode(call),
    messageId: 'ioOutsideOp',
    data: { fn: functionName(fn), call: name },
  });
}

function createRule(): YagniRule {
  return defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a plain function that does I/O outside an op.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let exempt = false;
      let reading: Reading | undefined;
      return {
        before(): void {
          exempt = isOutOfScope(context);
        },
        Program(program: Node): void {
          reading = exempt ? undefined : readFile(context, program);
        },
        CallExpression(node: Node): void {
          if (reading !== undefined) check(reading, asRecord(node));
        },
      };
    },
  });
}

export const noIoOutsideOpRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, createRule()),
);
