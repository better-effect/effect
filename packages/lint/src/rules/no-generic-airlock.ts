import type { Context, Node, Variable } from '@oxlint/plugins';
import { causeOf, panic } from '@better-effect/kernel';
import { findBorder } from '../airlocks/border-search.ts';
import { BORDER_DOOR_OPTIONS_SCHEMA, isInBorder } from '../kit/airlock-border.ts';
import {
  asNode,
  asRecord,
  descendantNodes,
  descendantsInOrder,
  firstOf,
  identifierName,
  isInside,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { isFunctionNode } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { exportCallees } from '../kit/export-calls.ts';
import { classCandidates, isFunctionWithBody } from '../kit/exported-functions.ts';
import type { Candidate } from '../kit/exported-functions.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { scopeOf } from '../kit/imports.ts';
import { membersOf, unwrapped } from '../kit/local-binding.ts';
import { listOf, visibleVariable } from '../kit/node-guards.ts';
import { returnedExpressions } from '../kit/scan.ts';
import { DEFAULT_AIRLOCK_DIRS, DEFAULT_AIRLOCK_MODULES } from './airlock-at-edges.ts';

const RULE_NAME = 'no-generic-airlock';
const ANONYMOUS = 'function';
const DEFAULTS = Object.freeze({
  airlockDirs: DEFAULT_AIRLOCK_DIRS,
  airlockModules: DEFAULT_AIRLOCK_MODULES,
});
const NON_PUBLIC_ACCESS: ReadonlySet<string> = new Set(['private', 'protected']);
const CLASS_TYPES: ReadonlySet<unknown> = new Set(['ClassDeclaration', 'ClassExpression']);

interface Reading {
  readonly context: Context;
  readonly isAirlock: (callee: unknown) => boolean;
  readonly isAirlockSync: (callee: unknown) => boolean;
}

interface Definition {
  readonly kind: string;
  readonly node: NodeRecord;
}

function replacesBefore(identifier: NodeRecord, use: NodeRecord): boolean {
  const assignment = parentOf(identifier);
  if (assignment?.['type'] !== 'AssignmentExpression') return false;
  if (assignment['operator'] !== '=' || assignment['left'] !== identifier) return false;
  const statement = parentOf(assignment);
  if (statement?.['type'] !== 'ExpressionStatement') return false;
  const block = parentOf(statement);
  return block !== undefined && rangeOf(assignment)[1] <= rangeOf(use)[0] && isInside(use, block);
}

function isReassigned(variable: Variable, use: NodeRecord): boolean {
  return variable.references.some(
    (reference) => reference.isWrite() && replacesBefore(asRecord(reference.identifier), use),
  );
}

function definitionOf(context: Context, identifier: NodeRecord): Definition | undefined {
  const name = identifierName(identifier);
  if (name === undefined) return undefined;
  const variable = visibleVariable(scopeOf(context, identifier), name);
  if (variable === undefined || isReassigned(variable, identifier)) return undefined;
  const found = listOf(variable.defs)
    .filter(isRecord)
    .filter((definition) => definition['type'] !== 'Type')
    .at(-1);
  if (found === undefined || !isRecord(found['node'])) return undefined;
  return { kind: String(found['type']), node: found['node'] };
}

function boundValue(context: Context, identifier: NodeRecord): NodeRecord | undefined {
  const definition = definitionOf(context, identifier);
  if (definition?.kind === 'FunctionName' || definition?.kind === 'ClassName') {
    return definition.node;
  }
  if (definition?.kind !== 'Variable') return undefined;
  if (identifierName(definition.node['id']) === undefined) return undefined;
  return unwrapped(definition.node['init']);
}

function resolved(
  context: Context,
  value: unknown,
  open: ReadonlySet<NodeRecord> = new Set(),
): NodeRecord | undefined {
  const node = unwrapped(value);
  if (node?.['type'] !== 'Identifier') return node;
  if (open.has(node)) return undefined;
  const next = boundValue(context, node);
  return next === undefined ? node : resolved(context, next, new Set([...open, node]));
}

function isGlobalName(context: Context, value: unknown, name: string): boolean {
  const node = unwrapped(value);
  if (node === undefined || identifierName(node) !== name) return false;
  const variable = visibleVariable(scopeOf(context, node), name);
  return variable === undefined || variable.defs.length === 0;
}

function isGlobalObject(context: Context, value: unknown): boolean {
  const node = resolved(context, value);
  if (node?.['type'] !== 'MemberExpression') return isGlobalName(context, node, 'Object');
  return keyName(node) === 'Object' && isGlobalName(context, node['object'], 'globalThis');
}

function isFreeze(context: Context, callee: unknown): boolean {
  const node = resolved(context, callee);
  if (node?.['type'] !== 'MemberExpression' || keyName(node) !== 'freeze') return false;
  return isGlobalObject(context, node['object']);
}

function isDoorCall(reading: Reading, call: NodeRecord, open: ReadonlySet<NodeRecord>): boolean {
  if (reading.isAirlock(call['callee'])) return true;
  if (isFreeze(reading.context, call['callee'])) {
    return holdsDoor(reading, firstOf(call['arguments']), open);
  }
  const made = resolved(reading.context, call['callee']);
  return (
    isFunctionWithBody(made) &&
    returnedExpressions(made).some((inner) => holdsDoor(reading, inner, open))
  );
}

function holdsDoor(reading: Reading, value: unknown, open: ReadonlySet<NodeRecord>): boolean {
  const node = resolved(reading.context, value);
  if (node?.['type'] !== 'CallExpression' || open.has(node)) return false;
  return isDoorCall(reading, node, new Set([...open, node]));
}

function parameterName(context: Context, fn: NodeRecord, value: unknown): string | undefined {
  const node = resolved(context, value);
  const definition = node === undefined ? undefined : definitionOf(context, node);
  return definition?.kind === 'Parameter' && definition.node === fn
    ? identifierName(node)
    : undefined;
}

function unchained(value: unknown): NodeRecord | undefined {
  const node = unwrapped(value);
  return node?.['type'] === 'ChainExpression' ? unwrapped(node['expression']) : node;
}

function soleResult(body: NodeRecord | undefined): unknown {
  if (body?.['type'] !== 'BlockStatement') return body;
  const statements = nodesOf(body['body']);
  const [only] = statements;
  if (statements.length !== 1) return undefined;
  if (only?.['type'] === 'ReturnStatement') return only['argument'];
  return only?.['type'] === 'ExpressionStatement' ? only['expression'] : undefined;
}

function hasWorkingDefault(parameter: NodeRecord): boolean {
  return [parameter, ...descendantNodes(parameter)].some(
    (node) =>
      node['type'] === 'AssignmentPattern' && unwrapped(node['right'])?.['type'] !== 'Literal',
  );
}

function onlyCall(fn: NodeRecord): NodeRecord | undefined {
  if (fn['generator'] === true || nodesOf(fn['params']).some(hasWorkingDefault)) return undefined;
  const result = unchained(soleResult(unwrapped(fn['body'])));
  const called = result?.['type'] === 'AwaitExpression' ? unchained(result['argument']) : result;
  return called?.['type'] === 'CallExpression' ? called : undefined;
}

function passedValue(argument: NodeRecord): unknown {
  return argument['type'] === 'SpreadElement' ? argument['argument'] : argument;
}

function callbackName(context: Context, fn: NodeRecord, argument: unknown): string | undefined {
  const node = unwrapped(argument);
  if (node === undefined || !isFunctionNode(node)) return parameterName(context, fn, node);
  const call = onlyCall(node);
  const plain = nodesOf(call?.['arguments']).every(
    (passed) =>
      parameterName(context, node, passedValue(passed)) !== undefined ||
      (node['type'] === 'FunctionExpression' &&
        passed['type'] === 'SpreadElement' &&
        isGlobalName(context, passed['argument'], 'arguments')),
  );
  return plain ? parameterName(context, fn, call?.['callee']) : undefined;
}

function genericDoor(reading: Reading, fn: NodeRecord): string | undefined {
  for (const node of descendantsInOrder(fn)) {
    if (node['type'] !== 'CallExpression') continue;
    const callee = node['callee'];
    if (!reading.isAirlockSync(callee) && !holdsDoor(reading, callee, new Set())) continue;
    const name = callbackName(reading.context, fn, firstOf(node['arguments']));
    if (name !== undefined) return name;
  }
  return undefined;
}

function candidateOf(fn: unknown, at: unknown): readonly Candidate[] {
  return isFunctionWithBody(fn) && isRecord(at) ? [{ fn, at }] : [];
}

function isPublicField(member: NodeRecord): boolean {
  const key = member['key'];
  if (member['type'] !== 'PropertyDefinition' || !isRecord(key)) return false;
  const access = String(member['accessibility']);
  return key['type'] !== 'PrivateIdentifier' && !NON_PUBLIC_ACCESS.has(access);
}

function classExports(declaration: NodeRecord): readonly Candidate[] {
  if (declaration['declare'] === true) return [];
  const fields = membersOf(declaration['body'])
    .filter(isPublicField)
    .flatMap((member) => candidateOf(unwrapped(member['value']), member['key']));
  return [...classCandidates(declaration), ...fields];
}

function valueExports(context: Context, value: unknown, at: unknown): readonly Candidate[] {
  const target = resolved(context, value);
  if (target !== undefined && CLASS_TYPES.has(target['type'])) return classExports(target);
  return candidateOf(target, at);
}

function localExports(context: Context, identifier: unknown): readonly Candidate[] {
  if (!isRecord(identifier)) return [];
  const at = definitionOf(context, identifier)?.node['id'];
  return valueExports(context, identifier, at);
}

function declarationExports(context: Context, declaration: NodeRecord): readonly Candidate[] {
  if (declaration['type'] === 'FunctionDeclaration') {
    return candidateOf(declaration, declaration['id']);
  }
  if (declaration['type'] === 'ClassDeclaration') return classExports(declaration);
  if (declaration['type'] !== 'VariableDeclaration' || declaration['declare'] === true) return [];
  return nodesOf(declaration['declarations']).flatMap((declarator) =>
    identifierName(declarator['id']) === undefined
      ? []
      : valueExports(context, declarator['init'], declarator['id']),
  );
}

function namedExports(context: Context, statement: NodeRecord): readonly Candidate[] {
  if (statement['exportKind'] === 'type') return [];
  const declaration = statement['declaration'];
  if (isRecord(declaration)) return declarationExports(context, declaration);
  if (isRecord(statement['source'])) return [];
  return nodesOf(statement['specifiers'])
    .filter((specifier) => specifier['exportKind'] !== 'type')
    .flatMap((specifier) => localExports(context, specifier['local']));
}

function defaultExports(context: Context, statement: NodeRecord): readonly Candidate[] {
  const node = unwrapped(statement['declaration']);
  if (node?.['type'] === 'Identifier') return localExports(context, node);
  if (node !== undefined && CLASS_TYPES.has(node['type'])) return classExports(node);
  return candidateOf(node, isRecord(node?.['id']) ? node['id'] : node);
}

function statementExports(context: Context, statement: NodeRecord): readonly Candidate[] {
  if (statement['type'] === 'ExportNamedDeclaration') return namedExports(context, statement);
  if (statement['type'] === 'ExportDefaultDeclaration') return defaultExports(context, statement);
  return [];
}

function runtimeExports(context: Context, body: readonly NodeRecord[]): readonly Candidate[] {
  const found = new Map<NodeRecord, Candidate>();
  for (const candidate of body.flatMap((statement) => statementExports(context, statement))) {
    if (!found.has(candidate.fn)) found.set(candidate.fn, candidate);
  }
  return [...found.values()];
}

function isBorderFile(context: Context, airlockDirs: readonly string[]): boolean {
  const { filename, cwd } = context;
  const found = findBorder(filename, cwd, airlockDirs);
  if (found.kind !== 'ok') return panic(causeOf(found));
  return isInBorder(filename, cwd, found.value);
}

function readingOf(context: Context, program: Node, modules: readonly string[]): Reading {
  const isAirlock = exportCallees(context, program, { name: 'airlock', modules });
  const isAirlockSync = exportCallees(context, program, { name: 'airlockSync', modules });
  return { context, isAirlock, isAirlockSync };
}

export const noGenericAirlockRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      docs: {
        description:
          'Report an exported border function that runs any callback through an airlock.',
      },
      type: 'problem',
      schema: [BORDER_DOOR_OPTIONS_SCHEMA],
    },
    defaultOptions: [DEFAULTS],
    createOnce: (context) => ({
      Program(program: Node): void {
        const [options] = readOptions<readonly [typeof DEFAULTS]>(context, [DEFAULTS]);
        if (!isBorderFile(context, options.airlockDirs)) return;
        const reading = readingOf(context, program, options.airlockModules);
        for (const { fn, at } of runtimeExports(context, nodesOf(asRecord(program)['body']))) {
          const callback = genericDoor(reading, fn);
          if (callback === undefined) continue;
          const data = { fn: identifierName(at) ?? ANONYMOUS, callback };
          context.report({ node: asNode(at), messageId: 'genericAirlock', data });
        }
      },
    }),
  }),
);
