import type { Context, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import { declaredNames, emittedName } from '../../kit/emitted-names.ts';
import type { CommandModel } from './commands.ts';
import { flagArgsText, handlerArgs, handlerParameterType } from './flags.ts';
import type { FlagModel } from './flags.ts';
import type { RunSite } from './run-site.ts';

function quote(text: string): string {
  return `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

function handlerName(sourceCode: SourceCode, command: CommandModel): string | undefined {
  if (command.handler === undefined || command.handlerName !== undefined)
    return command.handlerName;
  const preferred = `${command.local}Handler`;
  if (emittedName(sourceCode, preferred) === preferred) return preferred;
  const declared = declaredNames(sourceCode);
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${preferred}${String(suffix)}`;
    if (!declared.has(candidate)) return candidate;
  }
}

export function argsText(flags: readonly FlagModel[]): string {
  return flagArgsText(flags);
}

export function handlerText(
  sourceCode: SourceCode,
  command: CommandModel,
  name: string | undefined,
): string | undefined {
  const handler = command.handler;
  if (handler === undefined || name === undefined || command.handlerName !== undefined)
    return undefined;
  let text = sourceCode.getText(asNode(handler));
  const params = nodesOf(handler['params']);
  const parameter = params[0];
  if (parameter !== undefined && !isRecord(parameter['typeAnnotation'])) {
    const [handlerStart] = rangeOf(handler);
    const [, parameterEnd] = rangeOf(parameter);
    const offset = parameterEnd - handlerStart;
    const type = handlerParameterType(command.flagSpecs);
    text = `${text.slice(0, offset)}: ${type}${text.slice(offset)}`;
  }
  return `const ${name} = ${text};`;
}

function metaText(command: CommandModel, run: RunSite | undefined): string {
  const fields = [`name: ${quote(command.name)}`];
  if (command.description !== undefined) fields.push(`description: ${quote(command.description)}`);
  if (command.alias !== undefined) fields.push(`alias: ${quote(command.alias)}`);
  if (run?.rootName === command.local && run.versionText !== undefined)
    fields.push(`version: ${run.versionText}`);
  return `{ ${fields.join(', ')} }`;
}

function subcommandText(
  command: CommandModel,
  commands: ReadonlyMap<string, CommandModel>,
): string | undefined {
  if (command.subcommands.length === 0) return undefined;
  const children: string[] = [];
  for (const local of command.subcommands) {
    const child = commands.get(local);
    if (child === undefined) return undefined;
    const key = /^[A-Za-z_$][\w$]*$/.test(child.name) ? child.name : quote(child.name);
    children.push(`${key}: ${child.local}(deps)`);
  }
  return `{ ${children.join(', ')} }`;
}

function depsType(
  command: CommandModel,
  commands: ReadonlyMap<string, CommandModel>,
  name: string | undefined,
): string | undefined {
  const parts: string[] = [];
  if (command.handler !== undefined && name !== undefined)
    parts.push(`Deps<ReturnType<typeof ${name}>>`);
  for (const child of command.subcommands) {
    if (!commands.has(child)) return undefined;
    parts.push(`Parameters<typeof ${child}>[0]`);
  }
  return parts.length === 0 ? undefined : parts.join(' & ');
}

export function commandText(
  command: CommandModel,
  commands: ReadonlyMap<string, CommandModel>,
  run: RunSite | undefined,
  handler: string | undefined,
): string | undefined {
  const deps = depsType(command, commands, handler);
  if (deps === undefined) return undefined;
  const fields = [`meta: ${metaText(command, run)}`];
  if (command.flagSpecs.length > 0) fields.push(`args: { ${argsText(command.flagSpecs)} }`);
  const children = subcommandText(command, commands);
  if (children !== undefined) fields.push(`subCommands: ${children}`);
  if (handler !== undefined) {
    fields.push(
      `run: ({ args }) => runMain(${handler}(${handlerArgs(command.flagSpecs)}), { deps })`,
    );
  }
  return `const ${command.local} = (deps: ${deps}) => defineCommand({ ${fields.join(', ')} });`;
}

export function emitCommands(
  context: Context,
  commands: readonly CommandModel[],
  run: RunSite | undefined,
): readonly string[] | undefined {
  const lookup = new Map(commands.map((command) => [command.local, command]));
  const result: string[] = [];
  for (const command of commands) {
    const name = handlerName(context.sourceCode, command);
    const declaration = handlerText(context.sourceCode, command, name);
    if (declaration !== undefined) result.push(declaration);
    const generated = commandText(command, lookup, run, name);
    if (generated === undefined) return undefined;
    result.push(generated);
  }
  return result;
}

export function runText(run: RunSite): string {
  const deps = run.depsText ?? '{}';
  return `await runCli(${run.rootName}(${deps}));`;
}
