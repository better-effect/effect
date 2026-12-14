import { identifierName, nameOrValueOf, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { TreeScope } from './bindings.ts';
import type { CommandModel } from './commands.ts';
import { commandText, cittyImportText, handlerText, runText } from './emit.ts';
import type { RunModel } from './run-site.ts';

export interface RangeEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export interface TreeModel {
  readonly commands: readonly CommandModel[];
  readonly run: RunModel | undefined;
  readonly handlers: ReadonlyMap<string, string>;
}

const PLATFORM_SOURCE = '@effect/platform-node';

function withNewline(text: string, end: number): number {
  return text[end] === '\n' ? end + 1 : end;
}

function removalOf(text: string, statement: NodeRecord): RangeEdit {
  const [start, end] = rangeOf(statement);
  return { range: [start, withNewline(text, end)], text: '' };
}

function handlerNameOf(command: CommandModel, model: TreeModel): string | undefined {
  if (command.handler?.kind === 'named') return command.handler.name;
  return model.handlers.get(command.name);
}

function commandEdit(scope: TreeScope, model: TreeModel, command: CommandModel): RangeEdit {
  const children = (command.children ?? []).map((node) => {
    return model.commands.find((candidate) => candidate.name === identifierName(node));
  });
  const handlerName = handlerNameOf(command, model);
  const version = model.run?.root === command.name ? model.run.version : undefined;
  const subs = children.filter((child): child is CommandModel => child !== undefined);
  const body = commandText({
    command,
    handlerName,
    children: subs,
    version,
  });
  const handler = command.handler;
  const hoisted =
    handler?.kind === 'inline' && handlerName !== undefined
      ? handlerText(scope.text, handlerName, command.entries, handler)
      : undefined;
  const [start, end] = rangeOf(command.statement);
  return { range: [start, end], text: hoisted === undefined ? body : `${hoisted}\n${body}` };
}

function platformImports(scope: TreeScope): readonly NodeRecord[] {
  return nodesOf(scope.program['body']).filter(
    (statement) =>
      statement['type'] === 'ImportDeclaration' &&
      nameOrValueOf(statement['source']) === PLATFORM_SOURCE,
  );
}

function platformEdits(
  scope: TreeScope,
  model: TreeModel,
): {
  readonly edits: RangeEdit[];
  readonly removedWhole: Set<NodeRecord>;
} {
  const edits: RangeEdit[] = [];
  const removedWhole = new Set<NodeRecord>();
  const removable = model.run?.removable ?? new Set<string>();
  for (const statement of platformImports(scope)) {
    const specifiers = nodesOf(statement['specifiers']);
    const kept = specifiers.filter((specifier) => !removable.has(localOf(specifier)));
    if (kept.length === specifiers.length) continue;
    if (kept.length === 0) {
      edits.push(removalOf(scope.text, statement));
      removedWhole.add(statement);
    } else {
      const names = kept.map((specifier) => scope.text.slice(...rangeOf(specifier)));
      const [start, end] = rangeOf(statement);
      edits.push({
        range: [start, end],
        text: `import { ${names.join(', ')} } from '${PLATFORM_SOURCE}';`,
      });
    }
  }
  return { edits, removedWhole };
}

function localOf(specifier: NodeRecord): string {
  return identifierName(specifier['local']) ?? '';
}

function citySpot(scope: TreeScope, removedWhole: ReadonlySet<NodeRecord>): number | undefined {
  const imports = nodesOf(scope.program['body']).filter(
    (statement) => statement['type'] === 'ImportDeclaration' && !removedWhole.has(statement),
  );
  const last = imports.at(-1);
  return last === undefined ? undefined : rangeOf(last)[1];
}

function importEdit(
  scope: TreeScope,
  model: TreeModel,
  removedWhole: ReadonlySet<NodeRecord>,
): RangeEdit {
  const line = cittyImportText(model.run !== undefined);
  const at = citySpot(scope, removedWhole);
  return at === undefined
    ? { range: [0, 0], text: `${line}\n` }
    : { range: [at, at], text: `\n${line}` };
}

export function treeEdits(scope: TreeScope, model: TreeModel): RangeEdit[] {
  const edits: RangeEdit[] = [];
  for (const command of model.commands) edits.push(commandEdit(scope, model, command));
  for (const command of model.commands) {
    for (const statement of command.flagStatements) edits.push(removalOf(scope.text, statement));
  }
  if (model.run !== undefined) {
    const [start, end] = rangeOf(model.run.statement);
    edits.push({ range: [start, end], text: runText(model.run.root, model.run.deps) });
  }
  const platform = platformEdits(scope, model);
  edits.push(...platform.edits);
  edits.push(importEdit(scope, model, platform.removedWhole));
  return edits;
}
