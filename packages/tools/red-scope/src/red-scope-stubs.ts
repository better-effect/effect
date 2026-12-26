import ts from 'typescript';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { git } from '@better-effect/tools-io/git';
import type { GateFailure } from './commits.ts';
import { isFrozenPath } from './frozen-paths.ts';
import type { Commit } from './red-scope-history.ts';
import type { RedScopeSettings } from './settings.ts';

export type StubShapeFinding =
  | {
      readonly kind: 'logic';
      readonly file: string;
      readonly line: number;
      readonly header: string;
    }
  | { readonly kind: 'missing-import'; readonly file: string };

export interface StubRange {
  readonly fork: string;
  readonly red: string;
  readonly commits: readonly Commit[];
}

const STUB_NAME = 'notImplemented';
const STUB_IMPORT = "import { notImplemented } from '@better-effect/kernel';";
const NOT_CHECKED = 'red-scope: the stub shape is not checked: the branch has GREEN commits before';
const SHORT_SHA = 8;
const ADDED = 'A';
const MODIFIED = 'M';
const NUL = '\0';
const HUNK = Object.freeze(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/u);
const ARROW_END = Object.freeze(/\s*=>$/u);
const ALONE = Object.freeze(/^[\s,]*$/u);

export function isSourcePath(file: string, settings: RedScopeSettings): boolean {
  return settings.sourceFiles.test(file);
}

export function isToolScript(file: string, settings: RedScopeSettings): boolean {
  return settings.toolScripts.test(file);
}

function isStubScope(file: string, settings: RedScopeSettings): boolean {
  return (
    (isSourcePath(file, settings) || isToolScript(file, settings)) &&
    !file.endsWith('.d.ts') &&
    !isFrozenPath(file, settings)
  );
}

function normalize(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim();
}

export function addedLines(diff: string): readonly number[] {
  const lines: number[] = [];
  for (const line of diff.split('\n')) {
    const hunk = HUNK.exec(line);
    if (hunk === null) continue;
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    for (let offset = 0; offset < count; offset += 1) lines.push(start + offset);
  }
  return lines;
}

type Callable =
  | ts.ArrowFunction
  | ts.ConstructorDeclaration
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.GetAccessorDeclaration
  | ts.MethodDeclaration
  | ts.SetAccessorDeclaration;

interface Placed {
  readonly node: Callable;
  readonly depth: number;
}

interface Span {
  readonly first: number;
  readonly last: number;
}

function callableOf(node: ts.Node): Callable | undefined {
  return ts.isArrowFunction(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
    ? node
    : undefined;
}

function lineOf(source: ts.SourceFile, position: number): number {
  return source.getLineAndCharacterOfPosition(position).line + 1;
}

function placedCallables(source: ts.SourceFile): readonly Placed[] {
  const placed: Placed[] = [];
  const visit = (node: ts.Node, depth: number): void => {
    const callable = callableOf(node);
    if (callable !== undefined) placed.push({ node: callable, depth });
    const inside = callable === undefined ? depth : depth + 1;
    ts.forEachChild(node, (child) => {
      visit(child, inside);
    });
  };
  visit(source, 0);
  return placed;
}

function spanOf(source: ts.SourceFile, body: ts.ConciseBody): Span | undefined {
  if (!ts.isBlock(body)) {
    return { first: lineOf(source, body.getStart(source)), last: lineOf(source, body.end) };
  }
  const first = body.statements.at(0);
  const last = body.statements.at(-1);
  if (first === undefined || last === undefined) return undefined;
  return { first: lineOf(source, first.getStart(source)), last: lineOf(source, last.end) };
}

function innermostCallables(
  source: ts.SourceFile,
  placed: readonly Placed[],
  lines: ReadonlySet<number>,
): readonly Callable[] {
  const chosen = new Set<Callable>();
  for (const line of lines) {
    let best: Placed | undefined;
    for (const entry of placed) {
      const body = entry.node.body;
      const span = body === undefined ? undefined : spanOf(source, body);
      const holds = span !== undefined && span.first <= line && line <= span.last;
      if (holds && (best === undefined || entry.depth > best.depth)) best = entry;
    }
    if (best !== undefined) chosen.add(best.node);
  }
  return [...chosen];
}

function bodyText(source: ts.SourceFile, node: Callable): string {
  const body = node.body;
  return body === undefined ? '' : normalize(body.getText(source));
}

function isStubBody(body: ts.ConciseBody): boolean {
  if (!ts.isBlock(body) || body.statements.length !== 1) return false;
  const statement = body.statements.at(0);
  if (statement === undefined || !ts.isReturnStatement(statement)) return false;
  const call = statement.expression;
  return (
    call !== undefined &&
    ts.isCallExpression(call) &&
    ts.isIdentifier(call.expression) &&
    call.expression.text === STUB_NAME &&
    call.arguments.length === 0
  );
}

function headerOf(source: ts.SourceFile, node: Callable, body: ts.ConciseBody): string {
  const text = source.text.slice(node.getStart(source), body.getStart(source));
  return normalize(text).replace(ARROW_END, '');
}

type Declaration =
  | ts.BindingElement
  | ts.ClassDeclaration
  | ts.FunctionDeclaration
  | ts.ParameterDeclaration
  | ts.VariableDeclaration;

function declarationOf(node: ts.Node): Declaration | undefined {
  return ts.isBindingElement(node) ||
    ts.isClassDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isParameter(node) ||
    ts.isVariableDeclaration(node)
    ? node
    : undefined;
}

function declaresStub(source: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    const declaration = declarationOf(node);
    found ||=
      declaration?.name !== undefined &&
      ts.isIdentifier(declaration.name) &&
      declaration.name.text === STUB_NAME;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function standsAlone(source: ts.SourceFile, node: ts.PropertyAssignment): boolean {
  const first = lineOf(source, node.getStart(source));
  const last = lineOf(source, node.end);
  const starts = source.getLineStarts();
  const before = source.text.slice(starts[first - 1], node.getStart(source));
  const after = source.text.slice(node.end, starts[last]);
  return ALONE.test(before) && ALONE.test(after);
}

function stubPropertyLines(source: ts.SourceFile): ReadonlySet<number> {
  const lines = new Set<number>();
  if (declaresStub(source)) return lines;
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      !ts.isComputedPropertyName(node.name) &&
      ts.isIdentifier(node.initializer) &&
      node.initializer.text === STUB_NAME &&
      standsAlone(source, node)
    ) {
      const first = lineOf(source, node.getStart(source));
      const last = lineOf(source, node.end);
      for (let line = first; line <= last; line += 1) lines.add(line);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

function usesStubOnLines(source: ts.SourceFile, lines: ReadonlySet<number>): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === STUB_NAME) {
      found ||= lines.has(lineOf(source, node.getStart(source)));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function bindsStub(statement: ts.ImportDeclaration): boolean {
  const bindings = statement.importClause?.namedBindings;
  return (
    bindings !== undefined &&
    ts.isNamedImports(bindings) &&
    bindings.elements.some((element) => element.name.text === STUB_NAME)
  );
}

function importsStub(source: ts.SourceFile): boolean {
  return source.statements.some(
    (statement) => ts.isImportDeclaration(statement) && bindsStub(statement),
  );
}

function findingsIn(
  file: string,
  source: ts.SourceFile,
  lines: ReadonlySet<number>,
  known: ReadonlySet<string>,
): readonly StubShapeFinding[] {
  const findings: StubShapeFinding[] = [];
  const placed = placedCallables(source);
  const stubs = stubPropertyLines(source);
  const logicLines = new Set([...lines].filter((line) => !stubs.has(line)));
  for (const node of innermostCallables(source, placed, logicLines)) {
    const body = node.body;
    if (body === undefined || known.has(bodyText(source, node))) continue;
    if (!isStubBody(body)) {
      findings.push({
        kind: 'logic',
        file,
        line: lineOf(source, node.getStart(source)),
        header: headerOf(source, node, body),
      });
    }
  }
  if (usesStubOnLines(source, lines) && !importsStub(source)) {
    findings.push({ kind: 'missing-import', file });
  }
  return findings;
}

interface Touched {
  readonly file: string;
  readonly added: boolean;
}

function touchedFiles(output: string, settings: RedScopeSettings): readonly Touched[] {
  const fields = output.split(NUL);
  const touched: Touched[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const status = String(fields[index]);
    const file = String(fields[index + 1]);
    if ((status === ADDED || status === MODIFIED) && isStubScope(file, settings)) {
      touched.push({ file, added: status === ADDED });
    }
  }
  return touched;
}

async function fileFindings(
  cwd: string,
  fork: string,
  red: string,
  touched: Touched,
): Promise<Result<readonly StubShapeFinding[], GateFailure>> {
  const diff = await git(cwd, ['diff', '-U0', '--no-renames', fork, red, '--', touched.file]);
  if (diff.kind !== 'ok') return diff;
  const lines = new Set(addedLines(diff.value));
  if (lines.size === 0) return ok([]);
  const after = await git(cwd, ['show', `${red}:${touched.file}`]);
  if (after.kind !== 'ok') return after;
  if (touched.added) {
    return ok(findingsIn(touched.file, parse(touched.file, after.value), lines, new Set()));
  }
  const before = await git(cwd, ['show', `${fork}:${touched.file}`]);
  if (before.kind !== 'ok') return before;
  const baseSource = parse(touched.file, before.value);
  const known = new Set(placedCallables(baseSource).map(({ node }) => bodyText(baseSource, node)));
  return ok(findingsIn(touched.file, parse(touched.file, after.value), lines, known));
}

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function placeOf(finding: StubShapeFinding): number {
  return finding.kind === 'logic' ? finding.line : 0;
}

function compareFindings(left: StubShapeFinding, right: StubShapeFinding): number {
  if (left.file !== right.file) return left.file < right.file ? -1 : 1;
  return placeOf(left) - placeOf(right);
}

export async function stubShapeFindings(
  cwd: string,
  range: StubRange,
  settings: RedScopeSettings,
): Promise<Result<readonly StubShapeFinding[], GateFailure>> {
  const { fork, red, commits } = range;
  if (commits.some((entry) => entry.green)) {
    console.log(`${NOT_CHECKED} ${red.slice(0, SHORT_SHA)}.`);
    return ok([]);
  }
  const listed = await git(cwd, [
    'diff',
    '-z',
    '--no-renames',
    '--diff-filter=AM',
    '--name-status',
    fork,
    red,
    '--',
  ]);
  if (listed.kind !== 'ok') return listed;
  const found: StubShapeFinding[] = [];
  for (const touched of touchedFiles(listed.value, settings)) {
    const more = await fileFindings(cwd, fork, red, touched);
    if (more.kind !== 'ok') return more;
    found.push(...more.value);
  }
  return ok(found.toSorted(compareFindings));
}

export function stubShapeMessage(finding: StubShapeFinding, guide: string): readonly string[] {
  if (finding.kind === 'missing-import') {
    return [
      `red-scope: ${finding.file} uses notImplemented but does not import it.`,
      'Fix: add the import at the top of the file.',
      `  ${STUB_IMPORT}`,
      `Guide: ${guide}`,
    ];
  }
  return [
    `red-scope: ${finding.file}:${String(finding.line)} holds logic in a RED stub.`,
    'Fix: replace the body with the stub. GREEN writes the logic.',
    `  ${finding.header} { return ${STUB_NAME}(); }`,
    `Guide: ${guide}`,
  ];
}
