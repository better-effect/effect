import type {
  ArrowFunction,
  BindingElement,
  ClassLikeDeclaration,
  CompilerHost,
  EnumDeclaration,
  FunctionDeclaration,
  FunctionExpression,
  ImportDeclaration,
  ImportSpecifier,
  ModuleDeclaration,
  Node,
  ParameterDeclaration,
  SourceFile,
  Statement,
  TypeChecker,
  VariableDeclaration,
  VariableStatement,
} from 'typescript';
import {
  NodeFlags,
  SyntaxKind,
  createProgram,
  forEachChild,
  isArrowFunction,
  isBindingElement,
  isClassLike,
  isEnumDeclaration,
  isExportDeclaration,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isImportDeclaration,
  isModuleDeclaration,
  isNamedExports,
  isNamedImports,
  isParenthesizedExpression,
  isParameter,
  isStringLiteral,
  isVariableDeclaration,
  isVariableStatement,
} from 'typescript';

export type HelperFunction = ArrowFunction | FunctionDeclaration | FunctionExpression;

export const NO_RETRY_NAME = 'noRetryAirlock';

export const NO_RETRY_FILE = 'no-retry.ts';

const HELPER_MODULE: RegExp = Object.freeze(/^(?:\.\.?\/)(?:.*\/)?no-retry(?:\.[cm]?[jt]sx?)?$/u);

export function checkerOf(source: SourceFile): TypeChecker {
  const { fileName } = source;
  const host: CompilerHost = {
    getSourceFile: (name) => (name === fileName ? source : undefined),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => undefined,
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name === fileName,
    readFile: () => undefined,
  };
  const options = { allowJs: true, noLib: true, noResolve: true, strict: true };
  return createProgram([fileName], options, host).getTypeChecker();
}

type VariableNode = BindingElement | ParameterDeclaration | VariableDeclaration;

type NamedBlock = ClassLikeDeclaration | EnumDeclaration | ModuleDeclaration;

const isVariable = (node: Node): node is VariableNode =>
  isVariableDeclaration(node) || isParameter(node) || isBindingElement(node);

const isNamedBlock = (node: Node): node is NamedBlock =>
  isClassLike(node) || isEnumDeclaration(node) || isModuleDeclaration(node);

const isNamedFunction = (node: Node): node is FunctionDeclaration | FunctionExpression =>
  isFunctionDeclaration(node) || isFunctionExpression(node);

function declaredName(node: Node): string | undefined {
  if (!isVariable(node) && !isNamedBlock(node) && !isNamedFunction(node)) return undefined;
  const { name } = node;
  return name !== undefined && isIdentifier(name) ? name.text : undefined;
}

function declaredNames(file: SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (node: Node): void => {
    const name = declaredName(node);
    if (name !== undefined) names.add(name);
    forEachChild(node, visit);
  };
  visit(file);
  return names;
}

const moduleOf = ({ moduleSpecifier }: ImportDeclaration): string =>
  isStringLiteral(moduleSpecifier) ? moduleSpecifier.text : '';

function specifiersOf(statement: ImportDeclaration): readonly ImportSpecifier[] {
  const bindings = statement.importClause?.namedBindings;
  return bindings !== undefined && isNamedImports(bindings) ? bindings.elements : [];
}

const isTypeImport = (statement: ImportDeclaration): boolean =>
  statement.importClause?.phaseModifier === SyntaxKind.TypeKeyword;

const importedName = (specifier: ImportSpecifier): string =>
  (specifier.propertyName ?? specifier.name).text;

export function helperNamesIn(file: SourceFile): ReadonlySet<string> {
  const names = file.statements
    .filter(isImportDeclaration)
    .filter((statement) => !isTypeImport(statement) && HELPER_MODULE.test(moduleOf(statement)))
    .flatMap(specifiersOf)
    .filter((specifier) => !specifier.isTypeOnly && importedName(specifier) === NO_RETRY_NAME)
    .map(({ name }) => name.text);
  if (names.length === 0) return new Set();
  const declared = declaredNames(file);
  return new Set(names.filter((name) => !declared.has(name)));
}

function exportedLocalName(file: SourceFile): string | undefined {
  for (const statement of file.statements) {
    if (!isExportDeclaration(statement) || statement.isTypeOnly) continue;
    const { exportClause, moduleSpecifier } = statement;
    if (moduleSpecifier !== undefined || exportClause === undefined) continue;
    if (!isNamedExports(exportClause)) continue;
    const found = exportClause.elements.find(
      (element) => element.name.text === NO_RETRY_NAME && !element.isTypeOnly,
    );
    if (found !== undefined) return (found.propertyName ?? found.name).text;
  }
  return undefined;
}

function hasModifier(node: FunctionDeclaration | VariableStatement, kind: SyntaxKind): boolean {
  return node.modifiers?.some((modifier) => modifier.kind === kind) === true;
}

function constFunctions(statement: VariableStatement, name: string): readonly HelperFunction[] {
  const { declarations, flags } = statement.declarationList;
  if ((flags & NodeFlags.Const) === 0 || (flags & NodeFlags.Using) !== 0) return [];
  return declarations.flatMap(({ name: binding, initializer }) => {
    const isNamed = isIdentifier(binding) && binding.text === name;
    if (!isNamed || initializer === undefined) return [];
    let value = initializer;
    while (isParenthesizedExpression(value)) value = value.expression;
    return isArrowFunction(value) || isFunctionExpression(value) ? [value] : [];
  });
}

function functionsNamed(statement: Statement, name: string): readonly HelperFunction[] {
  if (isVariableStatement(statement)) return constFunctions(statement, name);
  return isFunctionDeclaration(statement) && statement.name?.text === name ? [statement] : [];
}

function isExportedHere(statement: Statement): boolean {
  if (!isVariableStatement(statement) && !isFunctionDeclaration(statement)) return false;
  return (
    hasModifier(statement, SyntaxKind.ExportKeyword) &&
    !hasModifier(statement, SyntaxKind.DefaultKeyword)
  );
}

export function exportedHelper(file: SourceFile): HelperFunction | undefined {
  const listed = exportedLocalName(file);
  const candidates = file.statements.filter(
    (statement) => listed !== undefined || isExportedHere(statement),
  );
  const found = candidates.flatMap((statement) =>
    functionsNamed(statement, listed ?? NO_RETRY_NAME),
  );
  return found.length === 1 ? found[0] : undefined;
}
