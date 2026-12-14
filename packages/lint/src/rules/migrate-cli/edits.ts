import type { Context, Fixer } from '@oxlint/plugins';
import {
  asNode,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsInOrder } from '../../kit/ast.ts';
import type { CommandModel } from './commands.ts';
import { runText } from './emit.ts';
import { externalFlagReadFallback, hasExternalRead, variableDeclarationsOf } from './flags.ts';
import type { CliBindings } from './bindings.ts';
import type { RunSite } from './run-site.ts';

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

function lineRange(source: string, node: NodeRecord): readonly [number, number] {
  const [start, rawEnd] = rangeOf(node);
  let end = rawEnd;
  if (source[end] === '\r' && source[end + 1] === '\n') end += 2;
  else if (source[end] === '\n') end += 1;
  return [start, end];
}

function withLineEnding(source: string, node: NodeRecord, text: string): string {
  const [, rawEnd] = rangeOf(node);
  const [, end] = lineRange(source, node);
  return text + source.slice(rawEnd, end);
}

function flagDeclarations(commands: readonly CommandModel[]): readonly NodeRecord[] {
  const found = new Set<NodeRecord>();
  for (const command of commands) {
    for (const flag of command.flagSpecs)
      if (flag.declaration !== undefined) found.add(flag.declaration);
  }
  return [...found];
}

export function flagReferenceFallback(
  context: Context,
  program: NodeRecord,
  bindings: CliBindings,
  commands: readonly CommandModel[],
): NodeRecord | undefined {
  const fallbacks: NodeRecord[] = [];
  const statements = commands.map((command) => command.statement);
  for (const declaration of flagDeclarations(commands)) {
    const name = identifierName(declaration['id']);
    if (name === undefined) continue;
    const users = commands.filter((command) =>
      command.flagSpecs.some((flag) => flag.declaration === declaration),
    );
    if (users.length <= 1 && !hasExternalRead(program, declaration, name, statements)) continue;
    const init = declaration['init'];
    if (isRecord(init) && isRecord(init['callee'])) fallbacks.push(init['callee']);
    const command = users[0];
    if (command !== undefined) fallbacks.push(command.callCallee);
  }
  const outsideRead = externalFlagReadFallback(
    context,
    program,
    bindings,
    variableDeclarationsOf(program),
    statements,
    commands[0]?.callCallee,
  );
  if (outsideRead !== undefined) fallbacks.push(outsideRead);
  return fallbacks.toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0])[0];
}

function within(node: NodeRecord, outer: NodeRecord): boolean {
  const [start, end] = rangeOf(node);
  const [outerStart, outerEnd] = rangeOf(outer);
  return outerStart <= start && end <= outerEnd;
}

function importLine(program: NodeRecord, run: RunSite | undefined): Edit | undefined {
  const body = nodesOf(program['body']);
  const imports = body.filter((node) => node['type'] === 'ImportDeclaration');
  const last = imports.at(-1);
  if (last === undefined) return undefined;
  const [, end] = rangeOf(last);
  const name = run === undefined ? 'defineCommand' : 'defineCommand, runMain as runCli';
  return { range: [end, end], text: `\nimport { ${name} } from 'citty';` };
}

function platformImportEdits(
  context: Context,
  program: NodeRecord,
  run: RunSite | undefined,
): readonly Edit[] {
  if (run === undefined) return [];
  const source = context.sourceCode.text;
  const edits: Edit[] = [];
  for (const statement of nodesOf(program['body'])) {
    if (
      statement['type'] !== 'ImportDeclaration' ||
      nameOrValueOf(statement['source']) !== '@effect/platform-node'
    )
      continue;
    const specifiers = nodesOf(statement['specifiers']);
    const kept = specifiers.filter((specifier) => {
      if (specifier['type'] !== 'ImportSpecifier') return true;
      const local = nameOrValueOf(specifier['local']);
      const imported = nameOrValueOf(specifier['imported']);
      if (
        local === undefined ||
        (imported !== 'NodeRuntime' && imported !== 'NodeServices' && imported !== 'NodeContext')
      )
        return true;
      return descendantsInOrder(program).some((node) => {
        if (
          node['type'] !== 'Identifier' ||
          identifierName(node) !== local ||
          within(node, statement)
        )
          return false;
        if (within(node, run.statement)) return false;
        return true;
      });
    });
    if (kept.length === specifiers.length) continue;
    if (kept.length === 0) {
      edits.push({ range: lineRange(source, statement), text: '' });
      continue;
    }
    const names = kept.map((specifier) => context.sourceCode.getText(asNode(specifier)));
    const replacement = `import { ${names.join(', ')} } from '@effect/platform-node';`;
    edits.push({ range: rangeOf(statement), text: replacement });
  }
  return edits;
}

export function treeEdits(
  context: Context,
  program: NodeRecord,
  commands: readonly CommandModel[],
  generated: readonly string[],
  run: RunSite | undefined,
): ((fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>[]) | undefined {
  const source = context.sourceCode.text;
  const commandChanges = commandEdits(source, commands, generated);
  if (commandChanges === undefined) return undefined;
  const flagChanges = flagEdits(source, program, commands);
  if (flagChanges === undefined) return undefined;
  const edits = [...commandChanges, ...flagChanges];
  if (run !== undefined) edits.push(runEdit(source, run));
  const importEdit = importLine(program, run);
  if (importEdit !== undefined) edits.push(importEdit);
  edits.push(...platformImportEdits(context, program, run));
  const ordered = edits.toSorted((left, right) => left.range[0] - right.range[0]);
  return (fixer: Fixer) =>
    ordered.map((edit) => fixer.replaceTextRange([...edit.range], edit.text));
}

function commandEdits(
  source: string,
  commands: readonly CommandModel[],
  generated: readonly string[],
): Edit[] | undefined {
  const edits: Edit[] = [];
  let index = 0;
  for (const command of commands) {
    const count = command.handler !== undefined && command.handlerName === undefined ? 2 : 1;
    const output = generated.slice(index, index + count);
    if (output.length !== count) return undefined;
    index += count;
    edits.push({
      range: lineRange(source, command.statement),
      text: withLineEnding(source, command.statement, output.join('\n')),
    });
  }
  return edits;
}

function flagEdits(
  source: string,
  program: NodeRecord,
  commands: readonly CommandModel[],
): Edit[] | undefined {
  const edits: Edit[] = [];
  const statements = commands.map((command) => command.statement);
  for (const declaration of flagDeclarations(commands)) {
    const id = declaration['id'];
    const name = identifierName(id);
    if (name === undefined || hasExternalRead(program, declaration, name, statements))
      return undefined;
    const statement = declaration['parent'];
    if (isRecord(statement) && statement['type'] === 'VariableDeclaration') {
      const line = lineRange(source, statement);
      if (!edits.some((edit) => edit.range[0] === line[0])) edits.push({ range: line, text: '' });
    }
  }
  return edits;
}

function runEdit(source: string, run: RunSite): Edit {
  return {
    range: lineRange(source, run.statement),
    text: withLineEnding(source, run.statement, runText(run)),
  };
}
