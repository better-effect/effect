import path from 'node:path';
import ts from 'typescript';

/** The callees whose first argument is a test title. */
export const TITLE_CALLEES: readonly string[] = ['it', 'test', 'describe'];

/** The title callee that registers a suite and not a single test. */
export const SUITE_CALLEE = 'describe';

/** The module the title callees must be imported from. */
export const RUNNER_MODULE = '@rstest/core';

/** The rule harness: it registers the tests of one rule from its case arrays. */
export const HARNESS_CALLEE = 'runRuleCases';

/** The only module the harness callee is accepted from, relative to the repository root. */
export const HARNESS_PATH = 'packages/lint/test/harness.ts';

/** The modifiers a registration may carry and still prove. */
export const REGISTER_MODIFIERS: readonly string[] = ['only', 'concurrent'];

/** The modifier that focuses a registration, so that the runner skips its unfocused siblings. */
export const FOCUS_MODIFIER = 'only';

/** What a rule id looks like. */
export const RULE_ID_PATTERN: RegExp = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** The value of a property that the syntax of the file does not settle. */
export const UNKNOWN = 'unknown';

/** The last value of one property: an expression, `UNKNOWN`, or undefined when nothing sets it. */
export type PropertyValue = ts.Expression | typeof UNKNOWN | undefined;

export interface Callee {
  readonly root: string;
  readonly modifiers: readonly string[];
}

/** The top-level names of one file that a call may refer to; no other declaration can hide one. */
export interface Names {
  readonly constants: ReadonlyMap<string, ts.Expression>;
  readonly functions: ReadonlySet<string>;
}

/** What the registration passes know about one file. */
export interface Facts extends Names {
  /** The recognized callees that are value imports of the right module and declared nowhere else. */
  readonly bound: ReadonlySet<string>;
  /** Per suite call of focus discovery: some registration below it is focused. */
  readonly focusBelow: Map<ts.CallExpression, boolean>;
  /** The focused calls that focus discovery has seen. */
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

/** The initializer of a top-level constant that the node names, else the node itself, without casts. */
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

export function isHarnessModule(specifier: string, file: string): boolean {
  return (
    specifier.startsWith('.') &&
    path.posix.join(path.posix.dirname(file), specifier) === HARNESS_PATH
  );
}

export interface NamedImport {
  readonly specifier: string;
  readonly typeOnly: boolean;
  readonly elements: readonly ts.ImportSpecifier[];
}

/** The named specifiers of an import declaration; undefined for every other statement. */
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

/** The recognized names one statement imports as values, without an alias. */
export function importedCallees(statement: ts.Statement, file: string): readonly string[] {
  const found = namedImportOf(statement);
  if (found === undefined || found.typeOnly) return [];
  const accepts = (name: string): boolean =>
    name === HARNESS_CALLEE
      ? isHarnessModule(found.specifier, file)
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

/**
 * The names the file declares more than once, at any depth. A function declaration without a body is
 * erased, so it does not count.
 */
export function repeatedNames(nodes: readonly ts.Node[]): ReadonlySet<string> {
  const names = nodes
    .filter((node) => !ts.isFunctionDeclaration(node) || node.body !== undefined)
    .flatMap((node) => declaredName(node) ?? []);
  return new Set(names.filter((name, index) => names.indexOf(name) !== index));
}

/** Stricter than scope resolution too: a name declared twice may be hidden, so it resolves to nothing. */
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

/** A stricter check than scope resolution: the name is imported once and declared nowhere else. */
export function boundCallees(
  sourceFile: ts.SourceFile,
  file: string,
  nodes: readonly ts.Node[],
): ReadonlySet<string> {
  const imported = sourceFile.statements.flatMap((statement) => importedCallees(statement, file));
  const declared = nodes.map(declaredName);
  return new Set(
    imported.filter((name) => declared.filter((other) => other === name).length === 1),
  );
}

/** The calls that stand as statements of their own: only these can register. */
export function statementCalls(statements: readonly ts.Statement[]): readonly ts.CallExpression[] {
  return statements.flatMap((statement) =>
    ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression)
      ? [statement.expression]
      : [],
  );
}

/** The registration statements of the inline callback of a suite. */
export function suiteCalls(call: ts.CallExpression): readonly ts.CallExpression[] {
  const callback = call.arguments[1];
  if (callback === undefined) return [];
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return [];
  if (ts.isBlock(callback.body)) return statementCalls(callback.body.statements);
  return ts.isCallExpression(callback.body) ? [callback.body] : [];
}

/** The object and the name of a member access whose name the source spells out. */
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

/** The identifier that a chain of static member accesses starts at. */
export function rootOf(node: ts.Expression): ts.Identifier | undefined {
  const inner = unwrap(node);
  if (ts.isIdentifier(inner)) return inner;
  const member = staticMember(inner);
  return member === undefined ? undefined : rootOf(member.object);
}
