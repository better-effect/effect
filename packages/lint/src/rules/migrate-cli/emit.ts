import { isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { ArgModel } from './flags.ts';
import type { CommandModel, ConfigEntry, HandlerModel } from './commands.ts';

export interface EmitInput {
  readonly command: CommandModel;
  readonly handlerName: string | undefined;
  readonly children: readonly CommandModel[];
  readonly version: string | undefined;
}

export function quotedKey(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key}'`;
}

function argAccess(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? `args.${name}` : `args['${name}']`;
}

function argFields(arg: ArgModel): string {
  const fields = [`type: '${arg.type}'`];
  if (arg.type === 'enum') fields.push(`options: [${arg.options.join(', ')}]`);
  if (arg.defaultText !== undefined) fields.push(`default: ${arg.defaultText}`);
  else if (arg.type === 'boolean') fields.push('default: false');
  else fields.push('required: true');
  if (arg.description !== undefined) fields.push(`description: ${arg.description}`);
  if (arg.alias !== undefined) fields.push(`alias: ${arg.alias}`);
  return `{ ${fields.join(', ')} }`;
}

export function argsText(entries: readonly ConfigEntry[]): string | undefined {
  if (entries.length === 0) return undefined;
  const parts = entries.map((entry) => `${quotedKey(entry.arg.name)}: ${argFields(entry.arg)}`);
  return `{ ${parts.join(', ')} }`;
}

function callArgumentText(entries: readonly ConfigEntry[]): string {
  if (entries.length === 0) return '{}';
  const parts = entries.map((entry) => `${quotedKey(entry.key)}: ${argAccess(entry.arg.name)}`);
  return `{ ${parts.join(', ')} }`;
}

export function valueTypeText(entries: readonly ConfigEntry[]): string {
  const parts = entries.map((entry) => `readonly ${quotedKey(entry.key)}: ${entry.arg.valueType}`);
  return `{ ${parts.join('; ')} }`;
}

export function handlerText(
  text: string,
  handlerName: string,
  entries: readonly ConfigEntry[],
  handler: HandlerModel,
): string | undefined {
  if (handler.kind !== 'inline') return undefined;
  const [start, end] = rangeOf(handler.fn);
  const param = nodeParam(handler.fn);
  if (param === undefined) return undefined;
  const at = rangeOf(param)[1];
  const annotation = handler.typed ? '' : `: ${valueTypeText(entries)}`;
  const head = text.slice(start, at);
  const tail = text.slice(at, end);
  return `const ${handlerName} = ${head}${annotation}${tail};`;
}

function nodeParam(fn: NodeRecord): NodeRecord | undefined {
  const params = fn['params'];
  const first: unknown = Array.isArray(params) ? params[0] : undefined;
  return isRecord(first) ? first : undefined;
}

function metaText(input: EmitInput, command: CommandModel): string {
  const fields = [`name: '${command.commandName}'`];
  if (command.description !== undefined) fields.push(`description: ${command.description}`);
  if (command.alias !== undefined) fields.push(`alias: ${command.alias}`);
  if (input.version !== undefined) fields.push(`version: ${input.version}`);
  return `{ ${fields.join(', ')} }`;
}

function depsTypeOf(input: EmitInput): string {
  const { handlerName, children } = input;
  const own = handlerName === undefined ? [] : [`Deps<ReturnType<typeof ${handlerName}>>`];
  const sub = children.map((child) => `Parameters<typeof ${child.name}>[0]`);
  return [...own, ...sub].join(' & ');
}

function runFunction(entries: readonly ConfigEntry[], handlerName: string): string {
  const call = `${handlerName}(${callArgumentText(entries)})`;
  const head = entries.length === 0 ? '()' : '({ args })';
  return `${head} => runMain(${call}, { deps })`;
}

function subCommandsText(input: EmitInput): string {
  const parts = input.children.map(
    (child) => `${quotedKey(child.commandName)}: ${child.name}(deps)`,
  );
  return `subCommands: { ${parts.join(', ')} }`;
}

export function commandText(input: EmitInput): string {
  const { command, handlerName, children } = input;
  const fields = [`meta: ${metaText(input, command)}`];
  const args = argsText(command.entries);
  if (args !== undefined) fields.push(`args: ${args}`);
  if (children.length > 0) fields.push(subCommandsText(input));
  if (handlerName !== undefined) {
    const run = runFunction(command.entries, handlerName);
    fields.push(`run: ${run}`);
  }
  return `const ${command.name} = (deps: ${depsTypeOf(input)}) => defineCommand({ ${fields.join(', ')} });`;
}

export function runText(root: string, deps: string): string {
  return `await runCli(${root}(${deps}));`;
}

export function cittyImportText(hasRun: boolean): string {
  return hasRun
    ? "import { defineCommand, runMain as runCli } from 'citty';"
    : "import { defineCommand } from 'citty';";
}
