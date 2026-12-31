import type { Context, Fixer } from '@oxlint/plugins';
import {
  asNode,
  isInside,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredVariablesAt } from '../../kit/node-guards.ts';
import { PLATFORM_SOURCE } from './bindings.ts';
import type { CommandModel } from './commands.ts';
import { commandText, handlerNamesOf, handlerText, runText } from './emit.ts';
import type { RunSite } from './run-site.ts';

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

interface Source {
  readonly context: Context;
  readonly program: NodeRecord;
  readonly text: string;
  readonly newline: string;
}

const PLATFORM_RUN_NAMES: ReadonlySet<string> = new Set([
  'NodeRuntime',
  'NodeServices',
  'NodeContext',
]);
const DETACHED_SEMICOLON = Object.freeze(/^\s*;$/u);

function lineRange(source: Source, node: NodeRecord): readonly [number, number] {
  const [start, rawEnd] = rangeOf(node);
  let end = rawEnd;
  if (source.text[end] === '\r' && source.text[end + 1] === '\n') end += 2;
  else if (source.text[end] === '\n') end += 1;
  return [start, end];
}

function replacedRange(
  source: Source,
  statement: NodeRecord,
  body: NodeRecord | undefined,
): readonly [number, number] {
  const [start, end] = rangeOf(statement);
  if (body === undefined) return [start, end];
  const [, bodyEnd] = rangeOf(body);
  const rest = source.text.slice(bodyEnd, end);
  const detached = DETACHED_SEMICOLON.test(rest) && rest.includes('\n');
  return [start, detached ? bodyEnd : end];
}

function commandEdits(
  source: Source,
  commands: readonly CommandModel[],
  run: RunSite | undefined,
): readonly Edit[] {
  const { sourceCode } = source.context;
  const names = handlerNamesOf(sourceCode, commands);
  return commands.map((command) => {
    const name = names.get(command);
    const hoisted = handlerText(sourceCode, command, name);
    const generated = commandText(command, run, name);
    const lines = hoisted === undefined ? [generated] : [hoisted, generated];
    return {
      range: replacedRange(source, command.statement, command.declarator),
      text: lines.join(source.newline),
    };
  });
}

function flagEdits(source: Source, commands: readonly CommandModel[]): readonly Edit[] {
  const statements = new Set(
    commands
      .flatMap((command) => command.flagSpecs)
      .map((flag) => (flag.declaration === undefined ? undefined : parentOf(flag.declaration)))
      .filter((node): node is NodeRecord => node !== undefined),
  );
  return [...statements].map((statement) => ({ range: lineRange(source, statement), text: '' }));
}

function runEdits(source: Source, run: RunSite | undefined): readonly Edit[] {
  if (run === undefined) return [];
  const expression = run.statement['expression'];
  const body = isRecord(expression) ? expression : undefined;
  return [{ range: replacedRange(source, run.statement, body), text: runText(run) }];
}

function isKeptRead(read: NodeRecord, run: RunSite): boolean {
  return [run.versionNode, run.depsNode].some((kept) => kept !== undefined && isInside(read, kept));
}

function onlyRunReads(source: Source, specifier: NodeRecord, run: RunSite): boolean {
  const variable = declaredVariablesAt(source.context.sourceCode, specifier)[0];
  const reads = (variable?.references ?? [])
    .map((reference): unknown => reference.identifier)
    .filter(isRecord);
  return (
    reads.length > 0 &&
    reads.every((read) => isInside(read, run.statement) && !isKeptRead(read, run))
  );
}

function isDropped(source: Source, specifier: NodeRecord, run: RunSite): boolean {
  return (
    specifier['type'] === 'ImportSpecifier' &&
    PLATFORM_RUN_NAMES.has(nameOrValueOf(specifier['imported']) ?? '') &&
    onlyRunReads(source, specifier, run)
  );
}

interface ImportChange {
  readonly declaration: NodeRecord;
  readonly replacement?: string;
}

function platformChange(
  source: Source,
  declaration: NodeRecord,
  run: RunSite | undefined,
): ImportChange {
  if (run === undefined || nameOrValueOf(declaration['source']) !== PLATFORM_SOURCE) {
    return { declaration };
  }
  const specifiers = nodesOf(declaration['specifiers']);
  const kept = specifiers.filter((specifier) => !isDropped(source, specifier, run));
  if (kept.length === specifiers.length) return { declaration };
  const names = kept.map((specifier) => source.context.sourceCode.getText(asNode(specifier)));
  const replacement =
    names.length === 0 ? '' : `import { ${names.join(', ')} } from '${PLATFORM_SOURCE}';`;
  return { declaration, replacement };
}

function removal(source: Source, change: ImportChange): readonly Edit[] {
  const { declaration, replacement } = change;
  if (replacement === undefined) return [];
  return replacement === ''
    ? [{ range: lineRange(source, declaration), text: '' }]
    : [{ range: rangeOf(declaration), text: replacement }];
}

function anchored(source: Source, change: ImportChange, added: string): Edit {
  const { declaration, replacement } = change;
  const [start, end] = rangeOf(declaration);
  const text = `${source.newline}${added}`;
  return replacement === undefined
    ? { range: [end, end], text }
    : { range: [start, end], text: `${replacement}${text}` };
}

function importEdits(source: Source, run: RunSite | undefined): readonly Edit[] | undefined {
  const changes = nodesOf(source.program['body'])
    .filter((node) => node['type'] === 'ImportDeclaration')
    .map((declaration) => platformChange(source, declaration, run));
  const anchor = changes.findLast((change) => change.replacement !== '');
  if (anchor === undefined) return undefined;
  const names = run === undefined ? 'defineCommand' : 'defineCommand, runMain as runCli';
  const added = `import { ${names} } from 'citty';`;
  return [
    ...changes.filter((change) => change !== anchor).flatMap((change) => removal(source, change)),
    anchored(source, anchor, added),
  ];
}

function byPosition(left: Edit, right: Edit): number {
  const [leftStart, leftEnd] = left.range;
  const [rightStart, rightEnd] = right.range;
  return leftStart === rightStart ? leftEnd - rightEnd : leftStart - rightStart;
}

function overlaps(edits: readonly Edit[]): boolean {
  return edits.some((edit, index) => {
    const previous = edits[index - 1];
    return previous !== undefined && edit.range[0] < previous.range[1];
  });
}

export function treeEdits(
  context: Context,
  program: NodeRecord,
  commands: readonly CommandModel[],
  run: RunSite | undefined,
): ((fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>[]) | undefined {
  const { text } = context.sourceCode;
  const source: Source = {
    context,
    program,
    text,
    newline: text.includes('\r\n') ? '\r\n' : '\n',
  };
  const imports = importEdits(source, run);
  if (imports === undefined) return undefined;
  const ordered = [
    ...commandEdits(source, commands, run),
    ...flagEdits(source, commands),
    ...runEdits(source, run),
    ...imports,
  ].toSorted(byPosition);
  if (overlaps(ordered)) return undefined;
  return (fixer: Fixer) =>
    ordered.map((edit) => fixer.replaceTextRange([...edit.range], edit.text));
}
