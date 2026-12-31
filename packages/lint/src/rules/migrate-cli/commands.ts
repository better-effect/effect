import type { Context } from '@oxlint/plugins';
import {
  childNodes,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  rangeOf,
  variableDeclarationOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { scopeOf, variableNamed } from '../../kit/imports.ts';
import { declaratorBoundTo, isCommandCall } from './bindings.ts';
import type { CliBindings } from './bindings.ts';
import { commandChainOf, operandOf } from './command-chain.ts';
import type { CommandChain } from './command-chain.ts';
import { flagOf } from './flags.ts';
import type { FlagModel } from './flags.ts';

export interface HandlerModel {
  readonly node: NodeRecord;
  readonly identifier?: string;
  readonly parameterless: boolean;
}

export interface ChildModel {
  readonly local: string;
  readonly name: string;
}

export interface CommandModel {
  readonly name: string;
  readonly local: string;
  readonly statement: NodeRecord;
  readonly declarator: NodeRecord;
  readonly callCallee: NodeRecord;
  readonly flagSpecs: readonly FlagModel[];
  readonly handler?: HandlerModel;
  readonly description?: string;
  readonly alias?: string;
  readonly children: readonly ChildModel[];
}

export interface CommandScan {
  readonly commands: readonly CommandModel[];
  readonly declarators: readonly NodeRecord[];
  readonly fallbacks: readonly NodeRecord[];
}

interface Scan {
  readonly context: Context;
  readonly bindings: CliBindings;
  readonly fallbacks: NodeRecord[];
}

interface Declared {
  readonly statement: NodeRecord;
  readonly declarator: NodeRecord;
  readonly init: NodeRecord;
  readonly make: NodeRecord;
}

interface Draft {
  readonly chain: CommandChain;
  readonly model: CommandModel;
  readonly children: ChildModel[];
}

interface MakeArguments {
  readonly name: string;
  readonly config?: NodeRecord;
  readonly handler?: NodeRecord;
}

const MOST_MAKE_ARGUMENTS = 3;
const RESERVED_NAME = '__proto__';
const CAPTURED_CHILD = 'deps';
const CAPTURED_HANDLERS: ReadonlySet<string> = new Set(['args', 'deps']);
const HANDLER_FUNCTIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);
const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
  'ClassExpression',
]);

function calleeOf(call: NodeRecord): NodeRecord {
  return isRecord(call['callee']) ? call['callee'] : call;
}

function makeCallIn(scan: Scan, node: NodeRecord): NodeRecord | undefined {
  if (FUNCTION_TYPES.has(String(node['type']))) return undefined;
  if (isCommandCall(scan.context, scan.bindings, node, 'make')) return node;
  const inSourceOrder = childNodes(node).toSorted(
    (left, right) => rangeOf(left)[0] - rangeOf(right)[0],
  );
  for (const child of inSourceOrder) {
    const found = makeCallIn(scan, child);
    if (found !== undefined) return found;
  }
  return undefined;
}

function declaredIn(scan: Scan, statement: NodeRecord): readonly Declared[] {
  const declaration = variableDeclarationOf(statement);
  return nodesOf(declaration?.['declarations']).flatMap((declarator) => {
    const init = declarator['init'];
    if (!isRecord(init)) return [];
    const make = makeCallIn(scan, init);
    return make === undefined ? [] : [{ statement, declarator, init, make }];
  });
}

function isPlainCommand(statement: NodeRecord, declarator: NodeRecord): boolean {
  const id = declarator['id'];
  return (
    statement['kind'] === 'const' &&
    nodesOf(statement['declarations']).length === 1 &&
    identifierName(id) !== undefined &&
    isRecord(id) &&
    !isRecord(id['typeAnnotation'])
  );
}

function checkDeclaration(scan: Scan, declared: Declared): void {
  const { statement, declarator, make } = declared;
  const id = declarator['id'];
  if (statement['type'] === 'ExportNamedDeclaration') {
    if (isRecord(id)) scan.fallbacks.push(id);
  } else if (!isPlainCommand(statement, declarator)) {
    scan.fallbacks.push(calleeOf(make));
  }
}

function stringLiteral(node: NodeRecord | undefined): string | undefined {
  return node?.['type'] === 'Literal' && typeof node['value'] === 'string'
    ? node['value']
    : undefined;
}

function nameArgument(scan: Scan, make: NodeRecord, node: NodeRecord | undefined): string {
  const name = stringLiteral(node);
  if (name === undefined) scan.fallbacks.push(calleeOf(make));
  else if (name === '' && node !== undefined) scan.fallbacks.push(node);
  return name ?? '';
}

function restArguments(
  scan: Scan,
  second: NodeRecord | undefined,
  third: NodeRecord | undefined,
): Omit<MakeArguments, 'name'> {
  if (second === undefined) return {};
  const isConfig = second['type'] === 'ObjectExpression';
  if (third === undefined) return isConfig ? { config: second } : { handler: second };
  if (isConfig) return { config: second, handler: third };
  scan.fallbacks.push(second);
  return { handler: third };
}

function makeArguments(scan: Scan, make: NodeRecord): MakeArguments {
  const args = nodesOf(make['arguments']);
  const spread = args.find((argument) => argument['type'] === 'SpreadElement');
  const extra = spread ?? args[MOST_MAKE_ARGUMENTS];
  if (extra !== undefined) scan.fallbacks.push(extra);
  const [name, second, third] = args;
  return { name: nameArgument(scan, make, name), ...restArguments(scan, second, third) };
}

function keyName(key: NodeRecord, computed: boolean): string | undefined {
  if (computed) return undefined;
  const name = nameOrValueOf(key);
  return name === RESERVED_NAME ? undefined : name;
}

function isPlainProperty(property: NodeRecord): boolean {
  return (
    property['type'] === 'Property' && property['kind'] === 'init' && property['method'] !== true
  );
}

function configFlag(scan: Scan, property: NodeRecord): FlagModel | undefined {
  const { key, value } = property;
  if (!isPlainProperty(property) || !isRecord(key) || !isRecord(value)) {
    scan.fallbacks.push(property);
    return undefined;
  }
  const name = keyName(key, property['computed'] === true);
  if (name === undefined) {
    scan.fallbacks.push(key);
    return undefined;
  }
  const result = flagOf(scan.context, scan.bindings, value, name);
  if (result.failure === undefined) return result.flag;
  scan.fallbacks.push(result.failure);
  return undefined;
}

function configFlags(scan: Scan, config: NodeRecord | undefined): readonly FlagModel[] {
  const flags: FlagModel[] = [];
  const names = new Set<string>();
  for (const property of nodesOf(config?.['properties'])) {
    const flag = configFlag(scan, property);
    if (flag === undefined) continue;
    if (names.has(flag.name)) scan.fallbacks.push(flag.constructorCallee);
    names.add(flag.name);
    flags.push(flag);
  }
  return flags;
}

function refusedParameter(fn: NodeRecord): NodeRecord | undefined {
  const [first, second] = nodesOf(fn['params']);
  return first?.['type'] === 'RestElement' ? first : second;
}

function boundFunction(scan: Scan, identifier: NodeRecord): NodeRecord | undefined {
  const name = identifierName(identifier);
  if (name === undefined) return undefined;
  const definition = variableNamed(scopeOf(scan.context, identifier), name)?.defs.at(0);
  const node: unknown = definition?.node;
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'FunctionDeclaration') return node;
  const init = node['init'];
  return isRecord(init) && HANDLER_FUNCTIONS.has(String(init['type'])) ? init : undefined;
}

function handlerModel(
  scan: Scan,
  node: NodeRecord,
  fn: NodeRecord | undefined,
  identifier: string | undefined,
): HandlerModel {
  const refused = fn === undefined ? undefined : refusedParameter(fn);
  if (refused !== undefined) scan.fallbacks.push(refused);
  return {
    node,
    parameterless: fn !== undefined && nodesOf(fn['params']).length === 0,
    ...(identifier === undefined ? {} : { identifier }),
  };
}

function handlerOf(scan: Scan, node: NodeRecord): HandlerModel | undefined {
  if (HANDLER_FUNCTIONS.has(String(node['type']))) {
    return handlerModel(scan, node, node, undefined);
  }
  const identifier = identifierName(node);
  if (identifier === undefined || CAPTURED_HANDLERS.has(identifier)) {
    scan.fallbacks.push(node);
    return undefined;
  }
  return handlerModel(scan, node, boundFunction(scan, node), identifier);
}

function commandHandler(scan: Scan, node: NodeRecord | undefined): HandlerModel | undefined {
  if (node === undefined) return undefined;
  const operand = operandOf(scan.context, scan.bindings, node);
  if (operand.uncertain === undefined) return handlerOf(scan, operand.node);
  scan.fallbacks.push(operand.uncertain);
  return undefined;
}

function checkRunnable(
  scan: Scan,
  chain: CommandChain,
  make: NodeRecord,
  handler: NodeRecord | undefined,
): void {
  if (chain.children === undefined) {
    if (handler === undefined) scan.fallbacks.push(calleeOf(make));
  } else if (handler !== undefined) {
    scan.fallbacks.push(chain.children.callee);
  }
}

function draftOf(scan: Scan, declared: Declared): Draft {
  const { statement, declarator, make } = declared;
  const chain = commandChainOf(scan.context, scan.bindings, declared.init);
  const parsed: MakeArguments =
    chain.failure === undefined ? makeArguments(scan, make) : { name: '' };
  if (chain.failure === undefined) checkRunnable(scan, chain, make, parsed.handler);
  else scan.fallbacks.push(chain.failure);
  const handler = commandHandler(scan, parsed.handler);
  const children: ChildModel[] = [];
  const model: CommandModel = {
    name: parsed.name,
    local: identifierName(declarator['id']) ?? '',
    statement,
    declarator,
    callCallee: calleeOf(make),
    flagSpecs: configFlags(scan, parsed.config),
    ...(handler === undefined ? {} : { handler }),
    ...(chain.description === undefined ? {} : { description: chain.description }),
    ...(chain.alias === undefined ? {} : { alias: chain.alias }),
    children,
  };
  return { chain, model, children };
}

function childOf(
  scan: Scan,
  drafts: ReadonlyMap<NodeRecord, Draft>,
  node: NodeRecord,
): ChildModel | undefined {
  if (node['type'] !== 'Identifier') {
    const make = makeCallIn(scan, node);
    scan.fallbacks.push(make === undefined ? node : calleeOf(make));
    return undefined;
  }
  const declarator = declaratorBoundTo(scan.context, node);
  const found = declarator === undefined ? undefined : drafts.get(declarator);
  if (found === undefined || found.model.local === CAPTURED_CHILD) {
    scan.fallbacks.push(node);
    return undefined;
  }
  return { local: found.model.local, name: found.model.name };
}

function resolveChildren(scan: Scan, drafts: ReadonlyMap<NodeRecord, Draft>, draft: Draft): void {
  const names = new Set<string>();
  for (const node of draft.chain.children?.nodes ?? []) {
    const child = childOf(scan, drafts, node);
    if (child === undefined) continue;
    if (child.name === RESERVED_NAME || names.has(child.name)) scan.fallbacks.push(node);
    if (child.name !== '') names.add(child.name);
    draft.children.push(child);
  }
}

function importsCitty(program: NodeRecord): boolean {
  return nodesOf(program['body']).some(
    (statement) =>
      statement['type'] === 'ImportDeclaration' && nameOrValueOf(statement['source']) === 'citty',
  );
}

export function commandsOf(
  context: Context,
  program: NodeRecord,
  bindings: CliBindings,
): CommandScan {
  const scan: Scan = { context, bindings, fallbacks: [] };
  const declared = nodesOf(program['body']).flatMap((statement) => declaredIn(scan, statement));
  for (const entry of declared) checkDeclaration(scan, entry);
  const drafts = new Map(declared.map((entry) => [entry.declarator, draftOf(scan, entry)]));
  for (const draft of drafts.values()) resolveChildren(scan, drafts, draft);
  const commands = [...drafts.values()].map((draft) => draft.model);
  const first = commands[0];
  if (first !== undefined && importsCitty(program)) scan.fallbacks.push(first.callCallee);
  return { commands, declarators: [...drafts.keys()], fallbacks: scan.fallbacks };
}
