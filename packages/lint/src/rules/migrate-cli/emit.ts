import type { Context, SourceCode, Variable } from '@oxlint/plugins';
import { asNode, isRecord, nameOrValueOf, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredNames } from '../../kit/emitted-names.ts';
import { scopeOf, variableNamed } from '../../kit/imports.ts';
import type { CommandModel, HandlerModel } from './commands.ts';
import type { FlagModel } from './flags.ts';
import { isPlainName, propertyKey, quotedText } from './quoted-text.ts';
import type { RunSite } from './run-site.ts';

const CORE_SOURCE = '@better-effect/core';
const GENERATED_VALUES: readonly string[] = Object.freeze([
  'defineCommand',
  'runMain',
  'Deps',
  'runCli',
]);
const TYPE_DEFINITIONS: ReadonlySet<string> = new Set([
  'Type',
  'ClassName',
  'TSEnumName',
  'TSModuleName',
  'ImportBinding',
]);
const BARE_ARROW = Object.freeze(/^\s*(?:\/\*[\s\S]*?\*\/\s*)*=>/u);

function hasDefinition(variable: Variable): boolean {
  return variable.defs.length > 0;
}

function hasTypeDefinition(variable: Variable): boolean {
  return variable.defs.some((definition) => TYPE_DEFINITIONS.has(definition.type));
}

function isReused(variable: Variable, name: string): boolean {
  const definition = variable.defs.at(0);
  if (definition?.type !== 'ImportBinding') return false;
  const specifier: unknown = definition.node;
  const declaration: unknown = definition.parent;
  if (!isRecord(specifier) || !isRecord(declaration)) return false;
  const fromCore =
    nameOrValueOf(declaration['source']) === CORE_SOURCE &&
    nameOrValueOf(specifier['imported']) === name;
  const typeOnly = specifier['importKind'] === 'type' || declaration['importKind'] === 'type';
  return fromCore && (name === 'Deps' || (name === 'runMain' && !typeOnly));
}

function isTaken(context: Context, at: NodeRecord, name: string): boolean {
  const variable = variableNamed(scopeOf(context, at), name, hasDefinition);
  return variable !== undefined && !isReused(variable, name);
}

function isTypeHidden(context: Context, at: NodeRecord, name: string): boolean {
  return variableNamed(scopeOf(context, at), name, hasTypeDefinition) !== undefined;
}

export function conflictsOf(
  context: Context,
  commands: readonly CommandModel[],
  run: RunSite | undefined,
): boolean {
  const at = commands[0]?.declarator;
  if (at === undefined) return false;
  if (GENERATED_VALUES.some((name) => isTaken(context, at, name))) return true;
  if (run !== undefined && isTaken(context, run.statement, 'runCli')) return true;
  const hidesReturnType =
    commands.some((command) => command.handler !== undefined) &&
    isTypeHidden(context, at, 'ReturnType');
  const hidesParameters =
    commands.some((command) => command.children.length > 0) &&
    isTypeHidden(context, at, 'Parameters');
  return hidesReturnType || hidesParameters;
}

function usedNames(sourceCode: SourceCode): Set<string> {
  const names = new Set(declaredNames(sourceCode));
  for (const scope of sourceCode.scopeManager.scopes) {
    for (const reference of scope.references) names.add(reference.identifier.name);
  }
  return names;
}

function freshName(taken: ReadonlySet<string>, preferred: string): string {
  let candidate = preferred;
  for (let suffix = 2; taken.has(candidate); suffix += 1) {
    candidate = `${preferred}${String(suffix)}`;
  }
  return candidate;
}

export function handlerNamesOf(
  sourceCode: SourceCode,
  commands: readonly CommandModel[],
): ReadonlyMap<CommandModel, string> {
  const taken = usedNames(sourceCode);
  const names = new Map<CommandModel, string>();
  for (const command of commands) {
    if (command.handler === undefined) continue;
    const name = command.handler.identifier ?? freshName(taken, `${command.local}Handler`);
    taken.add(name);
    names.set(command, name);
  }
  return names;
}

function fieldText(flag: FlagModel): string {
  const fields = [`type: '${flag.type}'`];
  if (flag.options !== undefined) fields.push(`options: ${flag.options}`);
  if (flag.defaultText !== undefined) fields.push(`default: ${flag.defaultText}`);
  else if (flag.type === 'boolean') fields.push('default: false');
  else fields.push('required: true');
  if (flag.description !== undefined) {
    fields.push(`description: ${quotedText(flag.description)}`);
  }
  if (flag.alias !== undefined) fields.push(`alias: ${quotedText(flag.alias)}`);
  return `${propertyKey(flag.name)}: { ${fields.join(', ')} }`;
}

export function argsText(flags: readonly FlagModel[]): string {
  return flags.map(fieldText).join(', ');
}

function braced(entries: readonly string[], separator: string): string {
  return entries.length === 0 ? '{}' : `{ ${entries.join(separator)} }`;
}

function parameterType(flags: readonly FlagModel[]): string {
  const fields = flags.map((flag) => `readonly ${propertyKey(flag.key)}: ${flag.valueType}`);
  return braced(fields, '; ');
}

function handlerArguments(flags: readonly FlagModel[]): string {
  const fields = flags.map((flag) => {
    const access = isPlainName(flag.name) ? `args.${flag.name}` : `args[${quotedText(flag.name)}]`;
    return `${propertyKey(flag.key)}: ${access}`;
  });
  return braced(fields, ', ');
}

function typedHandler(
  sourceCode: SourceCode,
  handler: NodeRecord,
  flags: readonly FlagModel[],
): string {
  const text = sourceCode.getText(asNode(handler));
  const parameter = nodesOf(handler['params'])[0];
  if (parameter === undefined) return text;
  const isDefaulted = parameter['type'] === 'AssignmentPattern';
  const target = isDefaulted ? parameter['left'] : parameter;
  if (!isRecord(target) || isRecord(target['typeAnnotation'])) return text;
  const [handlerStart] = rangeOf(handler);
  const [start, end] = rangeOf(target);
  const before = text.slice(0, start - handlerStart);
  const named = text.slice(start - handlerStart, end - handlerStart);
  const after = text.slice(end - handlerStart);
  const typed = `${named}: ${parameterType(flags)}`;
  return BARE_ARROW.test(after) ? `${before}(${typed})${after}` : `${before}${typed}${after}`;
}

function isInline(handler: HandlerModel | undefined): handler is HandlerModel {
  return handler !== undefined && handler.identifier === undefined;
}

export function handlerText(
  sourceCode: SourceCode,
  command: CommandModel,
  name: string | undefined,
): string | undefined {
  const { handler } = command;
  if (!isInline(handler) || name === undefined) return undefined;
  return `const ${name} = ${typedHandler(sourceCode, handler.node, command.flagSpecs)};`;
}

function metaText(command: CommandModel, run: RunSite | undefined): string {
  const fields = [`name: ${quotedText(command.name)}`];
  if (command.description !== undefined) {
    fields.push(`description: ${quotedText(command.description)}`);
  }
  if (command.alias !== undefined) fields.push(`alias: ${quotedText(command.alias)}`);
  if (run?.rootName === command.local && run.versionText !== undefined) {
    fields.push(`version: ${run.versionText}`);
  }
  return `{ ${fields.join(', ')} }`;
}

function depsType(command: CommandModel, name: string | undefined): string {
  const own = name === undefined ? [] : [`Deps<ReturnType<typeof ${name}>>`];
  const inherited = command.children.map((child) => `Parameters<typeof ${child.local}>[0]`);
  return [...own, ...inherited].join(' & ');
}

function runField(command: CommandModel, name: string): string {
  if (command.handler?.parameterless === true) {
    return `run: () => runMain(${name}(), { deps })`;
  }
  const given = handlerArguments(command.flagSpecs);
  return `run: ({ args }) => runMain(${name}(${given}), { deps })`;
}

export function commandText(
  command: CommandModel,
  run: RunSite | undefined,
  name: string | undefined,
): string {
  const fields = [`meta: ${metaText(command, run)}`];
  if (command.flagSpecs.length > 0) fields.push(`args: { ${argsText(command.flagSpecs)} }`);
  if (command.children.length > 0) {
    const children = command.children.map(
      (child) => `${propertyKey(child.name)}: ${child.local}(deps)`,
    );
    fields.push(`subCommands: ${braced(children, ', ')}`);
  }
  if (name !== undefined) fields.push(runField(command, name));
  const deps = depsType(command, name);
  return `const ${command.local} = (deps: ${deps}) => defineCommand({ ${fields.join(', ')} });`;
}

export function runText(run: RunSite): string {
  return `await runCli(${run.rootName}(${run.depsText ?? '{}'}));`;
}
