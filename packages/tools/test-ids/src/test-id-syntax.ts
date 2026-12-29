import path from 'node:path';
import ts from 'typescript';

export const TITLE_CALLEES: readonly string[] = Object.freeze(['it', 'test', 'describe']);

export const SUITE_CALLEE = 'describe';

export const RUNNER_MODULE = '@rstest/core';

export const HARNESS_CALLEE = 'runRuleCases';

export const REGISTER_MODIFIERS: readonly string[] = Object.freeze(['only', 'concurrent']);

export const FOCUS_MODIFIER = 'only';

export const RULE_ID_PATTERN: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);

export const UNKNOWN = 'unknown';

export type PropertyValue = ts.Expression | typeof UNKNOWN | undefined;

export interface Callee {
  readonly root: string;
  readonly modifiers: readonly string[];
}

export interface Names {
  readonly constants: ReadonlyMap<string, ts.Expression>;
  readonly functions: ReadonlySet<string>;
}

export interface Facts extends Names {
  readonly bound: ReadonlySet<string>;
  readonly focusBelow: Map<ts.CallExpression, boolean>;
  readonly focused: Set<ts.CallExpression>;
  readonly proving: Set<ts.CallExpression>;
}

export function nodesOf(root: ts.Node): readonly ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    found.push(node);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(root, visit);
  return found;
}

export function calleeOf(call: ts.CallExpression): Callee | undefined {
  const modifiers: string[] = [];
  let target: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(target)) {
    modifiers.unshift(target.name.text);
    target = target.expression;
  }
  return ts.isIdentifier(target) ? { root: target.text, modifiers } : undefined;
}

export function unwrap(node: ts.Expression): ts.Expression {
  let inner = node;
  while (
    ts.isAsExpression(inner) ||
    ts.isSatisfiesExpression(inner) ||
    ts.isParenthesizedExpression(inner) ||
    ts.isNonNullExpression(inner) ||
    ts.isTypeAssertionExpression(inner)
  ) {
    inner = inner.expression;
  }
  return inner;
}

export function resolveLocal(node: ts.Expression, names: Names): ts.Expression {
  const inner = unwrap(node);
  return ts.isIdentifier(inner) ? (names.constants.get(inner.text) ?? inner) : inner;
}

export function constantsOf(
  statement: ts.Statement,
): readonly (readonly [string, ts.Expression])[] {
  if (!ts.isVariableStatement(statement)) return [];
  if ((statement.declarationList.flags & ts.NodeFlags.Const) === 0) return [];
  return statement.declarationList.declarations.flatMap(({ name, initializer }) =>
    ts.isIdentifier(name) && initializer !== undefined
      ? [[name.text, unwrap(initializer)] as const]
      : [],
  );
}

export function isHarnessModule(specifier: string, file: string, harness: string): boolean {
  return (
    specifier.startsWith('.') && path.posix.join(path.posix.dirname(file), specifier) === harness
  );
}

export interface NamedImport {
  readonly specifier: string;
  readonly typeOnly: boolean;
  readonly elements: readonly ts.ImportSpecifier[];
}

export function namedImportOf(statement: ts.Statement): NamedImport | undefined {
  if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
    return undefined;
  }
  const clause = statement.importClause;
  const bindings = clause?.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return undefined;
  return {
    specifier: statement.moduleSpecifier.text,
    typeOnly: clause?.phaseModifier === ts.SyntaxKind.TypeKeyword,
    elements: bindings.elements,
  };
}

export function importedCallees(
  statement: ts.Statement,
  file: string,
  harness: string,
): readonly string[] {
  const found = namedImportOf(statement);
  if (found === undefined || found.typeOnly) return [];
  const accepts = (name: string): boolean =>
    name === HARNESS_CALLEE
      ? isHarnessModule(found.specifier, file, harness)
      : found.specifier === RUNNER_MODULE && TITLE_CALLEES.includes(name);
  return found.elements
    .filter((element) => !element.isTypeOnly && element.propertyName === undefined)
    .map((element) => element.name.text)
    .filter(accepts);
}

export function valueDeclarationName(node: ts.Node): ts.Node | undefined {
  if (ts.isVariableDeclaration(node) || ts.isParameter(node)) return node.name;
  return ts.isBindingElement(node) ? node.name : undefined;
}

export function scopeDeclarationName(node: ts.Node): ts.Node | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) return node.name;
  return ts.isClassDeclaration(node) || ts.isClassExpression(node) ? node.name : undefined;
}

export function importBindingName(node: ts.Node): ts.Node | undefined {
  if (ts.isImportSpecifier(node) || ts.isImportClause(node)) return node.name;
  return ts.isNamespaceImport(node) || ts.isImportEqualsDeclaration(node) ? node.name : undefined;
}

export function declaredName(node: ts.Node): string | undefined {
  const name = valueDeclarationName(node) ?? scopeDeclarationName(node) ?? importBindingName(node);
  return name !== undefined && ts.isIdentifier(name) ? name.text : undefined;
}

export function repeatedNames(nodes: readonly ts.Node[]): ReadonlySet<string> {
  const names = nodes
    .filter((node) => !ts.isFunctionDeclaration(node) || node.body !== undefined)
    .flatMap((node) => declaredName(node) ?? []);
  return new Set(names.filter((name, index) => names.indexOf(name) !== index));
}

export function namesOf(sourceFile: ts.SourceFile, nodes: readonly ts.Node[]): Names {
  const repeated = repeatedNames(nodes);
  const constants = sourceFile.statements.flatMap(constantsOf);
  const functions = sourceFile.statements.flatMap((statement) =>
    ts.isFunctionDeclaration(statement) && statement.body !== undefined
      ? (statement.name?.text ?? [])
      : [],
  );
  return {
    constants: new Map(constants.filter(([name]) => !repeated.has(name))),
    functions: new Set(functions.filter((name) => !repeated.has(name))),
  };
}

export function boundCallees(
  sourceFile: ts.SourceFile,
  file: string,
  nodes: readonly ts.Node[],
  harness: string,
): ReadonlySet<string> {
  const imported = sourceFile.statements.flatMap((statement) =>
    importedCallees(statement, file, harness),
  );
  const declared = nodes.map(declaredName);
  return new Set(
    imported.filter((name) => declared.filter((other) => other === name).length === 1),
  );
}

export function statementCalls(statements: readonly ts.Statement[]): readonly ts.CallExpression[] {
  return statements.flatMap((statement) =>
    ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression)
      ? [statement.expression]
      : [],
  );
}

export function suiteCalls(call: ts.CallExpression): readonly ts.CallExpression[] {
  const callback = call.arguments[1];
  if (callback === undefined) return [];
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return [];
  if (ts.isBlock(callback.body)) return statementCalls(callback.body.statements);
  return ts.isCallExpression(callback.body) ? [callback.body] : [];
}

export function staticMember(
  node: ts.Node,
): { readonly object: ts.Expression; readonly name: string } | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return { object: node.expression, name: node.name.text };
  }
  if (!ts.isElementAccessExpression(node)) return undefined;
  const key = unwrap(node.argumentExpression);
  return ts.isStringLiteralLike(key) ? { object: node.expression, name: key.text } : undefined;
}

export function rootOf(node: ts.Expression): ts.Identifier | undefined {
  const inner = unwrap(node);
  if (ts.isIdentifier(inner)) return inner;
  const member = staticMember(inner);
  return member === undefined ? undefined : rootOf(member.object);
}
