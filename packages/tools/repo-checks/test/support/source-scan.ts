import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { parseSource } from '@better-effect/tools-io/typescript-source';

export const SCAN_ROOT = path.resolve(import.meta.dirname, '../../../../..');

const SKIPPED_FOLDERS: ReadonlySet<string> = new Set([
  'node_modules',
  'dist',
  'test',
  'fixtures',
  '__snapshots__',
]);

const SOURCE_ROOTS: readonly string[] = ['tools/scripts'];
const PACKAGE_GROUPS: readonly string[] = ['packages', 'packages/tools'];
const KERNEL_RESULT = 'packages/kernel/src/result.ts';

function folderEntries(
  folder: string,
): readonly { readonly name: string; readonly folder: boolean }[] {
  return readdirSync(path.join(SCAN_ROOT, folder), { withFileTypes: true }).map((entry) => ({
    name: entry.name,
    folder: entry.isDirectory(),
  }));
}

function sourcesIn(folder: string): readonly string[] {
  return folderEntries(folder).flatMap((entry) => {
    const relative = `${folder}/${entry.name}`;
    if (entry.folder) return SKIPPED_FOLDERS.has(entry.name) ? [] : sourcesIn(relative);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [relative] : [];
  });
}

function packageSourceFolders(): readonly string[] {
  return PACKAGE_GROUPS.flatMap((group) =>
    folderEntries(group)
      .filter((entry) => entry.folder && entry.name !== 'tools')
      .map((entry) => `${group}/${entry.name}/src`),
  ).filter((folder) => existsSync(path.join(SCAN_ROOT, folder)));
}

export function sourceFiles(): readonly string[] {
  return [...SOURCE_ROOTS, ...packageSourceFolders()].flatMap(sourcesIn);
}

export function airlockFiles(): readonly string[] {
  return sourceFiles().filter((file) => /\/airlocks\/[^/]+\.ts$/u.test(file));
}

export function isKernelResult(file: string): boolean {
  return file === KERNEL_RESULT;
}

export function parsed(file: string): ts.SourceFile {
  return parsedText(file, readFileSync(path.join(SCAN_ROOT, file), 'utf8'));
}

export function parsedText(file: string, text: string): ts.SourceFile {
  return parseSource(file, text);
}

export function nodesOf(source: ts.SourceFile): readonly ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function modifiersOf(statement: ts.Statement): readonly ts.ModifierLike[] {
  return ts.isFunctionDeclaration(statement) ||
    ts.isVariableStatement(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement)
    ? (statement.modifiers ?? [])
    : [];
}

function isExported(statement: ts.Statement): boolean {
  return modifiersOf(statement).some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword);
}

const TS_GUARD_NAME = Object.freeze(/^is[A-Z]/u);

function returnedCall(body: ts.ConciseBody | undefined): ts.CallExpression | undefined {
  if (body === undefined) return undefined;
  if (!ts.isBlock(body)) return ts.isCallExpression(body) ? body : undefined;
  const [only, ...rest] = body.statements;
  const returned = only !== undefined && ts.isReturnStatement(only) ? only.expression : undefined;
  return rest.length === 0 && returned !== undefined && ts.isCallExpression(returned)
    ? returned
    : undefined;
}

function isForwarding(
  call: ts.CallExpression,
  parameters: readonly ts.ParameterDeclaration[],
): boolean {
  const { expression } = call;
  const named = ts.isIdentifier(expression) && expression.text === 'unwrap';
  const guard =
    ts.isPropertyAccessExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === 'ts' &&
    TS_GUARD_NAME.test(expression.name.text);
  const names = parameters.map((parameter) => parameter.name.getText());
  const passes = call.arguments.every((argument) => names.includes(argument.getText()));
  return (named || guard) && passes;
}

function forwarderIn(statement: ts.Statement): boolean {
  if (ts.isFunctionDeclaration(statement)) {
    const call = returnedCall(statement.body);
    return call !== undefined && isForwarding(call, statement.parameters);
  }
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.every((declaration) => {
      const { initializer } = declaration;
      if (initializer === undefined) return false;
      if (ts.isIdentifier(initializer)) return initializer.text === 'unwrap';
      if (!ts.isArrowFunction(initializer)) return false;
      const call = returnedCall(initializer.body);
      return call !== undefined && isForwarding(call, initializer.parameters);
    });
  }
  return false;
}

export function onlyForwards(source: ts.SourceFile): boolean {
  const exported = source.statements.filter(
    (statement) => ts.isExportDeclaration(statement) || isExported(statement),
  );
  if (exported.length === 0) return false;
  return exported.every(
    (statement) =>
      (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined) ||
      (isExported(statement) && forwarderIn(statement)),
  );
}

function returnsMember(clause: ts.CaseOrDefaultClause, member: string): boolean {
  return clause.statements.some(
    (statement) =>
      ts.isReturnStatement(statement) &&
      statement.expression !== undefined &&
      ts.isPropertyAccessExpression(statement.expression) &&
      statement.expression.name.text === member,
  );
}

const CAUSE_MEMBERS: Readonly<Record<string, string>> = Object.freeze({
  failure: 'error',
  defect: 'defect',
  aborted: 'reason',
});

export function isCauseSwitch(node: ts.Node): boolean {
  if (!ts.isSwitchStatement(node)) return false;
  return Object.entries(CAUSE_MEMBERS).every(([label, member]) =>
    node.caseBlock.clauses.some(
      (clause) =>
        ts.isCaseClause(clause) &&
        ts.isStringLiteral(clause.expression) &&
        clause.expression.text === label &&
        returnsMember(clause, member),
    ),
  );
}

export function isKindRethrow(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false;
  const [first] = node.arguments;
  return (
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'unreachable' &&
    first !== undefined &&
    ts.isPropertyAccessExpression(first) &&
    first.name.text === 'kind'
  );
}
