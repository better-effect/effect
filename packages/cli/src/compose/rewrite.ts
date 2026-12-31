import { posix } from 'node:path';
import {
  SyntaxKind,
  createSourceFile,
  isArrowFunction,
  isCallExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isSatisfiesExpression,
  isVariableStatement,
  ScriptTarget,
} from 'typescript';
import type {
  CallExpression,
  ImportDeclaration,
  Node,
  SourceFile,
  Statement,
  VariableDeclaration,
  VariableStatement,
  ArrowFunction,
  FunctionExpression,
} from 'typescript';
import { identifierCounts, unwrap, walk } from './analysis.ts';
import type { EntryAnalysis } from './analysis.ts';
import { packageSpecifier, styleOfSource } from '../import-style.ts';
import type { ProjectInfo } from '../types.ts';

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const ABANDON_AFTER_VALUE = '2_000';
const ABANDON_CONSTANT = 'ABANDON_AFTER_MS';
const IDENTIFIER_KEY = Object.freeze(/^[A-Za-z_$][\w$]*$/);

export type Rewrite =
  | { readonly kind: 'changed'; readonly text: string }
  | { readonly kind: 'unchanged'; readonly reason: string | undefined };

function applyEdits(text: string, edits: readonly Edit[]): string {
  let out = text;
  for (const edit of [...edits].toSorted((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }
  return out;
}

function hasExport(statement: Statement): boolean {
  return (
    'modifiers' in statement &&
    Array.isArray(statement.modifiers) &&
    statement.modifiers.some((m: Node) => m.kind === SyntaxKind.ExportKeyword)
  );
}

export interface HandlerShape {
  readonly statement: Statement;
  readonly eventName: string;
  readonly handle: string | undefined;
  readonly composed: boolean;
}

const PLAIN_SHAPE = (statement: Statement): HandlerShape => ({
  statement,
  eventName: '',
  handle: undefined,
  composed: false,
});

function functionShape(statement: Statement, fn: ArrowFunction | FunctionExpression): HandlerShape {
  const param = fn.parameters[0]?.name;
  const eventName = param !== undefined && isIdentifier(param) ? param.text : '';
  return { ...PLAIN_SHAPE(statement), eventName, handle: provided(fn, eventName) };
}

function shapeOfDeclaration(statement: Statement, declaration: VariableDeclaration): HandlerShape {
  const init = declaration.initializer === undefined ? undefined : unwrap(declaration.initializer);
  if (init === undefined) return PLAIN_SHAPE(statement);
  if (isCallExpression(init)) {
    const composed = isIdentifier(init.expression) && init.expression.text === 'lambdaHandler';
    return { ...PLAIN_SHAPE(statement), composed };
  }
  return isArrowFunction(init) || isFunctionExpression(init)
    ? functionShape(statement, init)
    : PLAIN_SHAPE(statement);
}

function handlerOfStatement(statement: Statement): HandlerShape | undefined {
  if (isFunctionDeclaration(statement) && statement.name?.text === 'handler') {
    return PLAIN_SHAPE(statement);
  }
  if (!isVariableStatement(statement)) return undefined;
  const declaration = statement.declarationList.declarations.find(
    (d) => isIdentifier(d.name) && d.name.text === 'handler',
  );
  return declaration === undefined ? undefined : shapeOfDeclaration(statement, declaration);
}

export function findHandler(sf: SourceFile): HandlerShape | undefined {
  for (const statement of sf.statements) {
    if (!hasExport(statement)) continue;
    const shape = handlerOfStatement(statement);
    if (shape !== undefined) return shape;
  }
  return undefined;
}

function provideInner(n: Node): CallExpression | undefined {
  if (!isCallExpression(n) || !isIdentifier(n.expression) || n.expression.text !== 'provide') {
    return undefined;
  }
  const first = n.arguments[0];
  return first !== undefined && isCallExpression(first) ? first : undefined;
}

function providedBy(n: Node, eventName: string): string | undefined {
  const inner = provideInner(n);
  if (inner === undefined || !isIdentifier(inner.expression)) return undefined;
  const arg = inner.arguments[0];
  const matches =
    arg !== undefined && isIdentifier(arg) && arg.text === eventName && eventName !== '';
  return matches ? inner.expression.text : undefined;
}

function provided(fn: Node, eventName: string): string | undefined {
  let found: string | undefined;
  walk(fn, (n) => {
    found ??= providedBy(n, eventName);
  });
  return found;
}

function factoriesPackage(project: ProjectInfo, entry: SourceFile): string {
  return packageSpecifier('wire', styleOfSource(entry, project.importStyle));
}

export function lambdaSpecifier(project: ProjectInfo, entryRel: string): string {
  const relative = posix.relative(posix.dirname(entryRel), 'airlocks/lambda');
  const prefixed = relative.startsWith('.') ? relative : `./${relative}`;
  return `${prefixed}${project.extension}`;
}

function keyType(key: string): string {
  return IDENTIFIER_KEY.test(key) ? key : JSON.stringify(key);
}

function depsType(analysis: EntryAnalysis): string {
  const owner = new Map<string, string>();
  for (const spread of analysis.spreads) {
    for (const node of spread.nodes) owner.set(node.key, spread.local);
  }
  const lines = analysis.graph.factories.map((node) => {
    const map = owner.get(node.key) ?? '';
    return `  readonly ${keyType(node.key)}: Awaited<ReturnType<(typeof ${map})[${JSON.stringify(node.key).replaceAll('"', "'")}]>>;`;
  });
  return `type AppDeps = {\n${lines.join('\n')}\n};`;
}

function removalRange(sf: SourceFile, statement: Statement): { start: number; end: number } {
  const start = statement.getStart(sf);
  const end = sf.text[statement.end] === '\n' ? statement.end + 1 : statement.end;
  return { start, end };
}

function importEdit(
  sf: SourceFile,
  statement: ImportDeclaration,
  candidates: ReadonlySet<string>,
  used: ReadonlySet<string>,
): Edit | undefined {
  const bindings = statement.importClause?.namedBindings;
  if (bindings === undefined || !isNamedImports(bindings)) return undefined;
  const keep = bindings.elements.filter(
    (element) => !candidates.has(element.name.text) || used.has(element.name.text),
  );
  if (keep.length === bindings.elements.length) return undefined;
  if (keep.length > 0) {
    const kept = keep.map((element) => element.getText(sf)).join(', ');
    return { start: bindings.getStart(sf), end: bindings.end, text: `{ ${kept} }` };
  }
  if (statement.importClause?.name !== undefined) {
    return { start: bindings.getStart(sf), end: bindings.end, text: '' };
  }
  return { ...removalRange(sf, statement), text: '' };
}

function dropUnusedImports(text: string, candidates: ReadonlySet<string>): string {
  const sf = createSourceFile('entry.ts', text, ScriptTarget.Latest, true);
  const used = new Set<string>();
  for (const statement of sf.statements) {
    if (isImportDeclaration(statement)) continue;
    for (const name of identifierCounts(statement).keys()) used.add(name);
  }
  const edits: Edit[] = [];
  for (const statement of sf.statements) {
    if (!isImportDeclaration(statement)) continue;
    const edit = importEdit(sf, statement, candidates, used);
    if (edit !== undefined) edits.push(edit);
  }
  return applyEdits(text, edits);
}

function statementOf(sf: SourceFile, node: Node): Statement | undefined {
  return sf.statements.find((s) => s.pos <= node.pos && node.end <= s.end);
}

function declarationOf(sf: SourceFile, call: CallExpression): VariableDeclaration | undefined {
  const statement = statementOf(sf, call);
  if (statement === undefined || !isVariableStatement(statement)) return undefined;
  return statement.declarationList.declarations.find((d) => d.initializer === call);
}

const KEEP_FAILED_BUILD = "{ onBuildFailure: 'keep' }";

function isSoleUnexportedConst(statement: Statement | undefined): statement is VariableStatement {
  return (
    statement !== undefined &&
    isVariableStatement(statement) &&
    statement.declarationList.declarations.length === 1 &&
    !hasExport(statement)
  );
}

const unchanged = (reason: string | undefined): Rewrite => ({ kind: 'unchanged', reason });

function soleLayerStatement(
  sf: SourceFile,
  layerDecl: VariableDeclaration,
  layerName: string,
  counts: ReadonlyMap<string, number>,
): VariableStatement | undefined {
  const layerStatement = statementOf(sf, layerDecl);
  const sole = isSoleUnexportedConst(layerStatement) && (counts.get(layerName) ?? 0) === 2;
  return sole ? layerStatement : undefined;
}

function absorbableWireStatement(
  sf: SourceFile,
  wireCall: CallExpression,
  handler: HandlerShape,
  counts: ReadonlyMap<string, number>,
): { readonly statement: Statement; readonly wired: string } | undefined {
  const declaration = declarationOf(sf, wireCall);
  const statement = statementOf(sf, wireCall);
  if (declaration === undefined || !isIdentifier(declaration.name)) return undefined;
  if (!isSoleUnexportedConst(statement)) return undefined;
  const wired = declaration.name.text;
  const inHandler = identifierCounts(handler.statement).get(wired) ?? 0;
  if (inHandler === 0 || (counts.get(wired) ?? 0) !== inHandler + 1) return undefined;
  return { statement, wired };
}

interface LambdaRewrite {
  readonly edits: readonly Edit[];
  readonly removed: readonly Node[];
  readonly imports: readonly string[];
}

function lambdaRewrite(
  project: ProjectInfo,
  entryRel: string,
  analysis: EntryAnalysis,
  counts: ReadonlyMap<string, number>,
  wireArgs: string,
): LambdaRewrite | undefined {
  const { sf, wireCall } = analysis;
  const handler = sf === undefined ? undefined : findHandler(sf);
  if (sf === undefined || wireCall === undefined) return undefined;
  if (handler === undefined || handler.composed || handler.handle === undefined) return undefined;
  const absorbed = absorbableWireStatement(sf, wireCall, handler, counts);
  if (absorbed === undefined) return undefined;
  const constant = counts.has(ABANDON_CONSTANT) ? `${ABANDON_CONSTANT}_LAMBDA` : ABANDON_CONSTANT;
  const edits: Edit[] = [
    { ...removalRange(sf, absorbed.statement), text: '' },
    {
      start: handler.statement.getStart(sf),
      end: handler.statement.end,
      text: [
        `const ${constant} = ${ABANDON_AFTER_VALUE};`,
        'export const handler = lambdaHandler({',
        `  app: wire(${wireArgs}),`,
        `  handle: ${handler.handle},`,
        `  abandonAfter: ${constant},`,
        '});',
      ].join('\n'),
    },
  ];
  return {
    edits,
    removed: [handler.statement, absorbed.statement],
    imports: [`import { lambdaHandler } from '${lambdaSpecifier(project, entryRel)}';`],
  };
}

function importInsertion(sf: SourceFile, imports: readonly string[]): Edit {
  const lastImport = [...sf.statements].toReversed().find(isImportDeclaration);
  const at = lastImport?.end ?? 0;
  const lines = imports.join('\n');
  return { start: at, end: at, text: lastImport === undefined ? `${lines}\n` : `\n${lines}` };
}

function wireArguments(sf: SourceFile, ownOptions: Node | undefined): string {
  return `factories, ${ownOptions === undefined ? KEEP_FAILED_BUILD : ownOptions.getText(sf)}`;
}

interface EntryParts {
  readonly sf: SourceFile;
  readonly wireCall: CallExpression;
  readonly arg: Node;
  readonly layerDecl: VariableDeclaration;
  readonly layerName: string;
}

function entryParts(analysis: EntryAnalysis): EntryParts | undefined {
  const { sf, wireCall, layerDecl, layerName } = analysis;
  const arg = wireCall?.arguments[0];
  if (sf === undefined || wireCall === undefined || arg === undefined) return undefined;
  if (layerDecl === undefined || layerName === undefined) return undefined;
  return { sf, wireCall, arg, layerDecl, layerName };
}

export function rewriteEntry(
  project: ProjectInfo,
  entryRel: string,
  analysis: EntryAnalysis,
  asLambda: boolean,
): Rewrite {
  const parts = entryParts(analysis);
  if (parts === undefined) return unchanged(undefined);
  const { sf, wireCall, arg, layerDecl, layerName } = parts;
  const counts = identifierCounts(sf);
  const taken = ['factories', 'AppDeps', 'Factories'].find((name) => counts.has(name));
  if (taken !== undefined) return unchanged(`\`${taken}\` is already used in the entry`);
  const layerStatement = soleLayerStatement(sf, layerDecl, layerName, counts);
  if (layerStatement === undefined) {
    return unchanged(`\`${layerName}\` is exported, shared or used beyond \`wire(${layerName})\``);
  }
  const spreadText = analysis.spreads.map((spread) => `...${spread.local}`).join(', ');
  const edits: Edit[] = [
    {
      start: layerStatement.getStart(sf),
      end: layerStatement.end,
      text: `${depsType(analysis)}\nconst factories = { ${spreadText} } satisfies Factories<AppDeps>;`,
    },
  ];
  const imports = [`import type { Factories } from '${factoriesPackage(project, sf)}';`];
  const ownOptions = wireCall.arguments[1];
  const wireArgs = wireArguments(sf, ownOptions);
  const lambda = asLambda
    ? lambdaRewrite(project, entryRel, analysis, counts, wireArgs)
    : undefined;
  if (lambda === undefined) {
    const text = ownOptions === undefined ? wireArgs : 'factories';
    edits.push({ start: arg.getStart(sf), end: arg.end, text });
  } else {
    edits.push(...lambda.edits);
    imports.push(...lambda.imports);
  }
  edits.push(importInsertion(sf, imports));
  const text = applyEdits(sf.text, edits);
  return { kind: 'changed', text: lambda === undefined ? text : dropAbsorbed(text, lambda) };
}

function dropAbsorbed(text: string, lambda: LambdaRewrite): string {
  const names = new Set<string>();
  for (const node of lambda.removed)
    for (const name of identifierCounts(node).keys()) names.add(name);
  return dropUnusedImports(text, names);
}

export function isComposed(analysis: EntryAnalysis): boolean {
  const init = analysis.layerDecl?.initializer;
  return init !== undefined && isSatisfiesExpression(init);
}
