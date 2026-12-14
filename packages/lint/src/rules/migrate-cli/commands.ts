import {
  descendantNodes,
  identifierName,
  isRecord,
  literalOf,
  nameOrValueOf,
  nodesOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { CliMember, TreeScope } from './bindings.ts';
import { argumentsOf, cliCallMember, isReference, markBad, markUsed, textOf } from './bindings.ts';
import type { ArgModel } from './flags.ts';
import { flagOf } from './flags.ts';

export type HandlerModel =
  | { readonly kind: 'inline'; readonly fn: NodeRecord; readonly typed: boolean }
  | { readonly kind: 'named'; readonly name: string };

export interface ConfigEntry {
  readonly key: string;
  readonly arg: ArgModel;
}

export interface CommandModel {
  readonly statement: NodeRecord;
  readonly name: string;
  readonly commandName: string;
  readonly description: string | undefined;
  readonly alias: string | undefined;
  readonly entries: readonly ConfigEntry[];
  readonly handler: HandlerModel | undefined;
  readonly children: readonly NodeRecord[] | undefined;
  readonly flagStatements: readonly NodeRecord[];
  readonly callee: NodeRecord;
}

interface Draft {
  readonly commandName: string;
  readonly callee: NodeRecord;
  readonly description?: string;
  readonly alias?: string;
  readonly entries?: readonly ConfigEntry[];
  readonly handler?: HandlerModel;
  readonly children?: readonly NodeRecord[];
  readonly flagStatements?: readonly NodeRecord[];
}

const COMMAND_WRAPPERS: ReadonlySet<string> = new Set([
  'withDescription',
  'withAlias',
  'withSubcommands',
]);

function isPipe(callee: NodeRecord): boolean {
  return callee['type'] === 'MemberExpression' && nameOrValueOf(callee['property']) === 'pipe';
}

function programBody(scope: TreeScope): readonly NodeRecord[] {
  return nodesOf(scope.program['body']);
}

function topLevelDeclarator(
  scope: TreeScope,
  name: string,
): { readonly statement: NodeRecord; readonly declarator: NodeRecord } | undefined {
  for (const statement of programBody(scope)) {
    for (const declarator of nodesOf(statement['declarations'])) {
      if (identifierName(declarator['id']) === name) return { statement, declarator };
    }
  }
  return undefined;
}

export function referenceCountOutside(scope: TreeScope, name: string, inside: NodeRecord): number {
  const [from, to] = rangeOf(inside);
  return descendantNodes(scope.program).filter((node) => {
    const [start] = rangeOf(node);
    const within = start >= from && start < to;
    return identifierName(node) === name && isReference(node) && !within;
  }).length;
}

function commandUse(scope: TreeScope, node: NodeRecord): CliMember | undefined {
  return cliCallMember(node, scope.bindings);
}

function isCommandChain(scope: TreeScope, node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    return false;
  }
  const callee = node['callee'];
  if (isPipe(callee)) return isCommandChain(scope, callee['object']);
  return commandUse(scope, node)?.module === 'Command';
}

function makeDraft(
  scope: TreeScope,
  call: NodeRecord,
  args: readonly NodeRecord[],
): Draft | undefined {
  const commandName = args[0] === undefined ? undefined : literalOf(args[0]);
  if (commandName === undefined) {
    markBad(scope, call);
    return undefined;
  }
  if (args.length === 1) return made(scope, call, commandName, {});
  if (args.length !== 3 || args[1] === undefined || args[2] === undefined) {
    markBad(scope, call);
    return undefined;
  }
  const entries = configOf(scope, args[1], call);
  const handler = handlerOf(scope, args[2]);
  if (entries === undefined || handler === undefined) {
    markBad(scope, call);
    return undefined;
  }
  return made(scope, call, commandName, {
    entries: entries.entries,
    flagStatements: entries.statements,
    handler,
  });
}

function made(
  scope: TreeScope,
  call: NodeRecord,
  commandName: string,
  extra: Partial<Draft>,
): Draft {
  markUsed(scope, call);
  return { ...extra, commandName, callee: calleeOf(call) };
}

function calleeOf(call: NodeRecord): NodeRecord {
  return isRecord(call['callee']) ? call['callee'] : call;
}

interface ConfigResult {
  readonly entries: readonly ConfigEntry[];
  readonly statements: readonly NodeRecord[];
}

function configOf(
  scope: TreeScope,
  config: NodeRecord,
  call: NodeRecord,
): ConfigResult | undefined {
  if (config['type'] !== 'ObjectExpression') {
    markBad(scope, config);
    return undefined;
  }
  const entries: ConfigEntry[] = [];
  const statements: NodeRecord[] = [];
  for (const property of nodesOf(config['properties'])) {
    const entry = configEntry(scope, property, call, statements);
    if (entry === undefined) return undefined;
    entries.push(entry);
  }
  return { entries, statements };
}

function configEntry(
  scope: TreeScope,
  property: NodeRecord,
  call: NodeRecord,
  statements: NodeRecord[],
): ConfigEntry | undefined {
  const key = property['type'] === 'Property' ? nameOrValueOf(property['key']) : undefined;
  const value = property['value'];
  if (key === undefined || !isRecord(value)) {
    markBad(scope, property);
    return undefined;
  }
  if (value['type'] === 'Identifier') return referencedFlag(scope, key, value, call, statements);
  const arg = flagOf(scope, value);
  return arg === undefined ? undefined : { key, arg };
}

function referencedFlag(
  scope: TreeScope,
  key: string,
  identifier: NodeRecord,
  call: NodeRecord,
  statements: NodeRecord[],
): ConfigEntry | undefined {
  const name = identifierName(identifier);
  const found = name === undefined ? undefined : topLevelDeclarator(scope, name);
  if (found?.declarator['init'] === undefined) {
    markBad(scope, identifier);
    return undefined;
  }
  const init = found.declarator['init'];
  if (!isRecord(init) || referenceCountOutside(scope, name ?? '', call) !== 0) {
    markBad(scope, isRecord(init) ? init : identifier);
    return undefined;
  }
  const arg = flagOf(scope, init);
  if (arg === undefined) return undefined;
  statements.push(found.statement);
  return { key, arg };
}

function handlerOf(scope: TreeScope, node: NodeRecord): HandlerModel | undefined {
  if (node['type'] === 'Identifier') return { kind: 'named', name: String(node['name']) };
  const params = nodesOf(node['params']);
  if (node['type'] !== 'ArrowFunctionExpression' || params.length !== 1) {
    markBad(scope, node);
    return undefined;
  }
  const param = params[0];
  if (param === undefined) {
    markBad(scope, node);
    return undefined;
  }
  return { kind: 'inline', fn: node, typed: isRecord(param['typeAnnotation']) };
}

function commandDraft(scope: TreeScope, node: NodeRecord): Draft | undefined {
  if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    markBad(scope, node);
    return undefined;
  }
  const calleeNode = node['callee'];
  if (isPipe(calleeNode)) return pipedDraft(scope, node, calleeNode);
  const use = commandUse(scope, node);
  if (use?.module !== 'Command') {
    markBad(scope, node);
    return undefined;
  }
  if (use.member === 'make') return makeDraft(scope, node, argumentsOf(node));
  return wrappedCommand(scope, node, use, argumentsOf(node));
}

function pipedDraft(scope: TreeScope, node: NodeRecord, calleeNode: NodeRecord): Draft | undefined {
  const object = calleeNode['object'];
  const base = isRecord(object) ? commandDraft(scope, object) : undefined;
  let current: Draft | undefined = base;
  for (const step of argumentsOf(node)) {
    const use = stepUse(scope, step);
    const first = argumentsOf(step)[0];
    if (use === undefined || first === undefined || current === undefined) {
      markBad(scope, step);
      return undefined;
    }
    current = applyCommandWrapper(scope, current, use, first, step);
  }
  return current;
}

function stepUse(scope: TreeScope, step: NodeRecord): CliMember | undefined {
  if (step['type'] !== 'CallExpression' || argumentsOf(step).length !== 1) return undefined;
  const use = cliCallMember(step, scope.bindings);
  return use?.module === 'Command' && COMMAND_WRAPPERS.has(use.member) ? use : undefined;
}

function wrappedCommand(
  scope: TreeScope,
  node: NodeRecord,
  use: CliMember,
  args: readonly NodeRecord[],
): Draft | undefined {
  const [first, value] = args;
  if (args.length !== 2 || first === undefined || value === undefined) {
    markBad(scope, node);
    return undefined;
  }
  const base = commandDraft(scope, first);
  return base === undefined ? undefined : applyCommandWrapper(scope, base, use, value, node);
}

function applyCommandWrapper(
  scope: TreeScope,
  base: Draft,
  use: CliMember,
  value: NodeRecord,
  call: NodeRecord,
): Draft | undefined {
  markUsed(scope, call);
  if (use.member === 'withSubcommands') return subcommandsOf(scope, base, value, call);
  if (literalOf(value) === undefined) {
    markBad(scope, call);
    return undefined;
  }
  const text = textOf(scope, value);
  if (use.member === 'withDescription') return { ...base, description: text };
  if (use.member === 'withAlias') return { ...base, alias: text };
  markBad(scope, call);
  return undefined;
}

function subcommandsOf(
  scope: TreeScope,
  base: Draft,
  list: NodeRecord,
  call: NodeRecord,
): Draft | undefined {
  if (list['type'] !== 'ArrayExpression') {
    markBad(scope, call);
    return undefined;
  }
  const elements = nodesOf(list['elements']);
  if (elements.some((element) => identifierName(element) === undefined)) {
    markBad(scope, call);
    return undefined;
  }
  return { ...base, children: elements };
}

function declarationOf(
  scope: TreeScope,
  statement: NodeRecord,
  declarator: NodeRecord,
): CommandModel | undefined {
  const name = identifierName(declarator['id']);
  const init = declarator['init'];
  if (name === undefined || !isRecord(init)) return undefined;
  const draft = commandDraft(scope, init);
  if (draft === undefined) return undefined;
  return {
    statement,
    name,
    commandName: draft.commandName,
    description: draft.description,
    alias: draft.alias,
    entries: draft.entries ?? [],
    handler: draft.handler,
    children: draft.children,
    flagStatements: draft.flagStatements ?? [],
    callee: draft.callee,
  };
}

function exportedCommand(scope: TreeScope, statement: NodeRecord): void {
  const declaration = statement['declaration'];
  if (!isRecord(declaration)) return;
  for (const declarator of nodesOf(declaration['declarations'])) {
    const id = declarator['id'];
    if (isCommandChain(scope, declarator['init']) && isRecord(id)) markBad(scope, id);
  }
}

export function commandsOf(scope: TreeScope): readonly CommandModel[] {
  const commands: CommandModel[] = [];
  for (const statement of programBody(scope)) {
    if (statement['type'] === 'ExportNamedDeclaration') exportedCommand(scope, statement);
    if (statement['type'] !== 'VariableDeclaration') continue;
    for (const declarator of nodesOf(statement['declarations'])) {
      if (!isCommandChain(scope, declarator['init'])) continue;
      const model = declarationOf(scope, statement, declarator);
      if (model !== undefined) commands.push(model);
    }
  }
  return commands;
}
