import type { Context } from '@oxlint/plugins';
import { identifierName, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsInOrder } from '../../kit/ast.ts';
import { cliMemberOf } from './bindings.ts';
import type { CliBindings } from './bindings.ts';
import {
  configKey,
  configProperties,
  externalFlagReadFallback,
  flagOf,
  unsupportedFlagNode,
} from './flags.ts';
import type { FlagModel } from './flags.ts';

export interface CommandModel {
  readonly name: string;
  readonly local: string;
  readonly statement: NodeRecord;
  readonly declarator: NodeRecord;
  readonly call: NodeRecord;
  readonly callCallee: NodeRecord;
  readonly flags: readonly FlagModel[];
  readonly handler?: NodeRecord;
  readonly handlerName?: string;
  readonly description?: string;
  readonly alias?: string;
  readonly subcommands: readonly string[];
  readonly subcommandReferences: readonly NodeRecord[];
}

export interface CommandScan {
  readonly commands: readonly CommandModel[];
  readonly fallback?: NodeRecord;
}

function baseCall(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
): NodeRecord | undefined {
  for (const call of [expression, ...descendantsInOrder(expression)]) {
    if (call['type'] !== 'CallExpression') continue;
    const callee = call['callee'];
    const member = isRecord(callee) ? cliMemberOf(context, bindings, callee) : undefined;
    if (member?.module === 'Command' && member.member === 'make') return call;
  }
  return undefined;
}

function stringValue(node: unknown): string | undefined {
  return isRecord(node) && typeof node['value'] === 'string' ? node['value'] : undefined;
}

function propsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

function configFlags(
  context: Context,
  bindings: CliBindings,
  config: NodeRecord | undefined,
  declarations: ReadonlyMap<string, NodeRecord>,
): { readonly flags: readonly FlagModel[]; readonly fallback?: NodeRecord } | undefined {
  if (config === undefined) return { flags: [] };
  const properties = configProperties(config);
  if (properties === undefined) return undefined;
  const flags: FlagModel[] = [];
  for (const property of properties) {
    const key = configKey(property);
    const value = property['value'];
    if (key === undefined || !isRecord(value)) return undefined;
    const flag = flagOf(context, bindings, value, key, declarations);
    if (flag === undefined) {
      const fallback = unsupportedFlagNode(context, bindings, value, declarations);
      return fallback === undefined ? undefined : { flags, fallback };
    }
    flags.push(flag);
  }
  return { flags };
}

function chainCalls(init: NodeRecord): readonly NodeRecord[] {
  return [init, ...descendantsInOrder(init)].filter((node) => node['type'] === 'CallExpression');
}

function chainMember(
  context: Context,
  bindings: CliBindings,
  call: NodeRecord,
): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  const member = cliMemberOf(context, bindings, callee);
  return member?.module === 'Command' ? member.member : undefined;
}

function textArgument(call: NodeRecord): string | undefined {
  return propsOf(call)
    .map(stringValue)
    .find((entry) => entry !== undefined);
}

function commandDescription(
  context: Context,
  bindings: CliBindings,
  calls: readonly NodeRecord[],
): string | null | undefined {
  const call = calls.find((node) => chainMember(context, bindings, node) === 'withDescription');
  return call === undefined ? undefined : (textArgument(call) ?? null);
}

function commandAlias(
  context: Context,
  bindings: CliBindings,
  calls: readonly NodeRecord[],
): string | null | undefined {
  const call = calls.find((node) => chainMember(context, bindings, node) === 'withAlias');
  return call === undefined ? undefined : (textArgument(call) ?? null);
}

function commandSubcommands(
  context: Context,
  bindings: CliBindings,
  calls: readonly NodeRecord[],
): { readonly names: readonly string[]; readonly references: readonly NodeRecord[] } | undefined {
  const call = calls.find((node) => chainMember(context, bindings, node) === 'withSubcommands');
  if (call === undefined) return { names: [], references: [] };
  const array = propsOf(call).find((entry) => entry['type'] === 'ArrayExpression');
  if (!isRecord(array)) return undefined;
  const references = nodesOf(array['elements']);
  const names = references.map(identifierName);
  if (names.some((entry) => entry === undefined)) return undefined;
  return { names: names.filter((entry): entry is string => entry !== undefined), references };
}

function hasUnsupportedCommandMember(
  context: Context,
  bindings: CliBindings,
  calls: readonly NodeRecord[],
): boolean {
  return calls.some((call) => {
    const member = chainMember(context, bindings, call);
    return (
      member !== undefined &&
      member !== 'make' &&
      member !== 'pipe' &&
      member !== 'withDescription' &&
      member !== 'withAlias' &&
      member !== 'withSubcommands'
    );
  });
}

interface CommandBase {
  readonly local: string;
  readonly call: NodeRecord;
  readonly name: string;
  readonly config: NodeRecord | undefined;
  readonly handler: NodeRecord | undefined;
}

function commandBase(
  context: Context,
  bindings: CliBindings,
  declarator: NodeRecord,
): CommandBase | undefined {
  const local = identifierName(declarator['id']);
  const init = declarator['init'];
  if (local === undefined || !isRecord(init)) return undefined;
  const call = baseCall(context, bindings, init);
  if (call === undefined) return undefined;
  const parsed = commandArguments(call);
  return parsed === undefined ? undefined : { local, call, ...parsed };
}

function commandArguments(call: NodeRecord): Omit<CommandBase, 'local' | 'call'> | undefined {
  const args = propsOf(call);
  const name = stringValue(args[0]);
  if (name === undefined) return undefined;
  const config = isRecord(args[1]) && args[1]['type'] === 'ObjectExpression' ? args[1] : undefined;
  const handlerValue = config === undefined ? args[1] : args[2];
  if (handlerValue !== undefined && !isRecord(handlerValue)) return undefined;
  return { name, config, handler: isRecord(handlerValue) ? handlerValue : undefined };
}

function commandChain(
  context: Context,
  bindings: CliBindings,
  init: NodeRecord,
): {
  readonly description: string | null | undefined;
  readonly alias: string | null | undefined;
  readonly subcommands: ReturnType<typeof commandSubcommands>;
  readonly supported: boolean;
} {
  const calls = chainCalls(init);
  return {
    description: commandDescription(context, bindings, calls),
    alias: commandAlias(context, bindings, calls),
    subcommands: commandSubcommands(context, bindings, calls),
    supported: !hasUnsupportedCommandMember(context, bindings, calls),
  };
}

function commandModel(
  context: Context,
  bindings: CliBindings,
  statement: NodeRecord,
  declarator: NodeRecord,
  declarations: ReadonlyMap<string, NodeRecord>,
  unsupported: NodeRecord[],
): CommandModel | undefined {
  const init = declarator['init'];
  if (!isRecord(init)) return undefined;
  const base = commandBase(context, bindings, declarator);
  if (base === undefined) return undefined;
  const parsedFlags = configFlags(context, bindings, base.config, declarations);
  if (parsedFlags === undefined) return undefined;
  if (parsedFlags.fallback !== undefined) {
    unsupported.push(parsedFlags.fallback);
    return undefined;
  }
  return modelWithChain(context, bindings, statement, declarator, init, base, parsedFlags.flags);
}

function modelWithChain(
  context: Context,
  bindings: CliBindings,
  statement: NodeRecord,
  declarator: NodeRecord,
  init: NodeRecord,
  base: CommandBase,
  flags: readonly FlagModel[],
): CommandModel | undefined {
  const chain = commandChain(context, bindings, init);
  if (
    chain.description === null ||
    chain.alias === null ||
    chain.subcommands === undefined ||
    !chain.supported
  )
    return undefined;
  const callee = base.call['callee'];
  if (!isRecord(callee)) return undefined;
  const foundHandlerName = identifierName(base.handler);
  return {
    name: base.name,
    local: base.local,
    statement,
    declarator,
    call: base.call,
    callCallee: callee,
    flags,
    ...(base.handler === undefined ? {} : { handler: base.handler }),
    ...(foundHandlerName === undefined ? {} : { handlerName: foundHandlerName }),
    ...(chain.description === undefined ? {} : { description: chain.description }),
    ...(chain.alias === undefined ? {} : { alias: chain.alias }),
    subcommands: chain.subcommands.names,
    subcommandReferences: chain.subcommands.references,
  };
}

function topLevelDeclarations(
  program: NodeRecord,
): readonly { statement: NodeRecord; declarator: NodeRecord; exported: boolean }[] {
  return nodesOf(program['body']).flatMap((statement) => {
    const exported = statement['type'] === 'ExportNamedDeclaration';
    const declaration = exported ? statement['declaration'] : statement;
    if (!isRecord(declaration) || declaration['type'] !== 'VariableDeclaration') return [];
    const declarations = nodesOf(declaration['declarations']);
    return declarations.length === 1 && declarations[0] !== undefined
      ? [{ statement, declarator: declarations[0], exported }]
      : [];
  });
}

export function commandsOf(
  context: Context,
  program: NodeRecord,
  bindings: CliBindings,
): CommandScan {
  const declarations = declarationMap(program);
  const parsed = parseTopLevel(context, program, bindings, declarations);
  const fallbacks = [
    ...parsed.fallbacks,
    ...unparsedMakeFallbacks(context, program, bindings, parsed.parsedCalls),
    ...commandShapeFallbacks(parsed.commands),
  ];
  const flagFallback = externalFlagReadFallback(
    context,
    program,
    bindings,
    declarations,
    parsed.commands.map((command) => command.statement),
    parsed.commands[0]?.callCallee,
  );
  if (flagFallback !== undefined) fallbacks.push(flagFallback);
  const cittyImport = nodesOf(program['body']).some(
    (statement) =>
      statement['type'] === 'ImportDeclaration' &&
      isRecord(statement['source']) &&
      statement['source']['value'] === 'citty',
  );
  if (cittyImport && parsed.commands[0] !== undefined) {
    fallbacks.push(parsed.commands[0].callCallee);
  }
  const fallback = firstFallback(fallbacks);
  return { commands: parsed.commands, ...(fallback === undefined ? {} : { fallback }) };
}

function declarationMap(program: NodeRecord): Map<string, NodeRecord> {
  const declarations = new Map<string, NodeRecord>();
  for (const node of descendantsInOrder(program)) {
    if (node['type'] !== 'VariableDeclarator') continue;
    const local = identifierName(node['id']);
    if (local !== undefined) declarations.set(local, node);
  }
  return declarations;
}

interface ParsedCommands {
  readonly commands: readonly CommandModel[];
  readonly fallbacks: readonly NodeRecord[];
  readonly parsedCalls: ReadonlySet<NodeRecord>;
}

function parseTopLevel(
  context: Context,
  program: NodeRecord,
  bindings: CliBindings,
  declarations: ReadonlyMap<string, NodeRecord>,
): ParsedCommands {
  const found: CommandModel[] = [];
  const fallbacks: NodeRecord[] = [];
  const parsedCalls = new Set<NodeRecord>();
  for (const { statement, declarator, exported } of topLevelDeclarations(program)) {
    const init = declarator['init'];
    if (!isRecord(init)) continue;
    const call = baseCall(context, bindings, init);
    if (call === undefined) continue;
    parsedCalls.add(call);
    if (exported) {
      const id = declarator['id'];
      if (isRecord(id)) fallbacks.push(id);
    }
    const unsupported: NodeRecord[] = [];
    const model = commandModel(context, bindings, statement, declarator, declarations, unsupported);
    if (model === undefined) {
      const callee = call['callee'];
      const fallback = unsupported[0] ?? callee;
      if (isRecord(fallback)) fallbacks.push(fallback);
      continue;
    }
    found.push(model);
  }
  return { commands: found, fallbacks, parsedCalls };
}

function unparsedMakeFallbacks(
  context: Context,
  program: NodeRecord,
  bindings: CliBindings,
  parsedCalls: ReadonlySet<NodeRecord>,
): NodeRecord[] {
  const fallbacks: NodeRecord[] = [];
  for (const node of [program, ...descendantsInOrder(program)]) {
    if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) continue;
    const member = cliMemberOf(context, bindings, node['callee']);
    if (member?.module === 'Command' && member.member === 'make' && !parsedCalls.has(node)) {
      fallbacks.push(node['callee']);
    }
  }
  return fallbacks;
}

function commandShapeFallbacks(commands: readonly CommandModel[]): NodeRecord[] {
  const fallbacks: NodeRecord[] = [];
  for (const command of commands) {
    const child = command.subcommandReferences.find(
      (reference) => !commands.some((entry) => entry.local === identifierName(reference)),
    );
    if (child !== undefined) fallbacks.push(child);
    if (command.handler === undefined && command.subcommands.length === 0) {
      fallbacks.push(command.callCallee);
    }
  }
  return fallbacks;
}

function firstFallback(fallbacks: readonly NodeRecord[]): NodeRecord | undefined {
  return fallbacks.toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0])[0];
}
