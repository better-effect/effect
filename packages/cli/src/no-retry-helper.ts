import type {
  ArrowFunction,
  BindingElement,
  ClassLikeDeclaration,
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
  TypeNode,
  VariableDeclaration,
  VariableStatement,
} from 'typescript';
import {
  NodeFlags,
  ScriptTarget,
  SyntaxKind,
  createSourceFile,
  forEachChild,
  isArrowFunction,
  isBindingElement,
  isBlock,
  isCallExpression,
  isClassLike,
  isEnumDeclaration,
  isExportDeclaration,
  isFunctionDeclaration,
  isFunctionExpression,
  isFunctionLike,
  isFunctionTypeNode,
  isIdentifier,
  isImportDeclaration,
  isModuleDeclaration,
  isNamedExports,
  isNamedImports,
  isNamedTupleMember,
  isArrayTypeNode,
  isOptionalTypeNode,
  isTupleTypeNode,
  isParameter,
  isRestTypeNode,
  isReturnStatement,
  isStringLiteral,
  isTypeReferenceNode,
  isVariableDeclaration,
  isVariableStatement,
  transpileModule,
} from 'typescript';

type HelperFunction = ArrowFunction | FunctionDeclaration | FunctionExpression;

export const NO_RETRY_NAME = 'noRetryAirlock';

export const NO_RETRY_FILE = 'no-retry.ts';

export const NO_RETRY_TEXT = `import { airlock } from '@better-effect/core';
import type { Airlock } from '@better-effect/core';

export function noRetryAirlock<E>(classify: (thrown: unknown) => E): Airlock<E> {
  return airlock({ classify, retryOnError: false });
}
`;

const CORE_MODULE = '@better-effect/core';

const HELPER_MODULE: RegExp = Object.freeze(/^\.\.?\/(?:.*\/)?no-retry(?:\.[cm]?[jt]sx?)?$/u);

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

interface Imported {
  readonly local: string;
  readonly isValue: boolean;
}

function importsOf(
  file: SourceFile,
  name: string,
  accepts: (module: string) => boolean,
): readonly Imported[] {
  return file.statements
    .filter(isImportDeclaration)
    .filter((statement) => accepts(moduleOf(statement)))
    .flatMap((statement) =>
      specifiersOf(statement)
        .filter((specifier) => (specifier.propertyName ?? specifier.name).text === name)
        .map((specifier) => ({
          local: specifier.name.text,
          isValue: !specifier.isTypeOnly && !isTypeImport(statement),
        })),
    );
}

export function helperNamesIn(file: SourceFile): ReadonlySet<string> {
  const imported = importsOf(file, NO_RETRY_NAME, (module) => HELPER_MODULE.test(module));
  const names = imported.filter(({ isValue }) => isValue).map(({ local }) => local);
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
  return declarations.flatMap(({ name: binding, type, initializer }) => {
    const isNamed = isIdentifier(binding) && binding.text === name;
    if (!isNamed || type !== undefined || initializer === undefined) return [];
    return isArrowFunction(initializer) || isFunctionExpression(initializer) ? [initializer] : [];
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

function exportedHelper(file: SourceFile): HelperFunction | undefined {
  const listed = exportedLocalName(file);
  const candidates = file.statements.filter(
    (statement) => listed !== undefined || isExportedHere(statement),
  );
  const found = candidates.flatMap((statement) =>
    functionsNamed(statement, listed ?? NO_RETRY_NAME),
  );
  return found.length === 1 ? found[0] : undefined;
}

const isPositional = (parameter: ParameterDeclaration): boolean =>
  parameter.dotDotDotToken === undefined &&
  isIdentifier(parameter.name) &&
  parameter.name.text !== 'this';

const isOpenType = (type: TypeNode | undefined): boolean =>
  type === undefined ||
  type.kind === SyntaxKind.UnknownKeyword ||
  type.kind === SyntaxKind.AnyKeyword;

function takesAnyResult(result: TypeNode, helper: HelperFunction): boolean {
  if (isOpenType(result)) return true;
  if (!isTypeReferenceNode(result) || !isIdentifier(result.typeName)) return false;
  const { text } = result.typeName;
  const generics = helper.typeParameters ?? [];
  return generics.some(({ name, constraint }) => name.text === text && constraint === undefined);
}

function takesGeneratedClassifier(type: TypeNode, helper: HelperFunction): boolean {
  if (!isFunctionTypeNode(type) || type.typeParameters !== undefined) return false;
  const [cause] = type.parameters;
  if (cause === undefined || !isPositional(cause)) return false;
  return isOpenType(cause.type) && takesAnyResult(type.type, helper);
}

function isClassifierParameter(helper: HelperFunction): boolean {
  const [parameter] = helper.parameters;
  if (parameter === undefined || !isPositional(parameter)) return false;
  return parameter.type === undefined || takesGeneratedClassifier(parameter.type, helper);
}

function isArrayLike(type: TypeNode): boolean {
  if (isArrayTypeNode(type)) return true;
  if (!isTypeReferenceNode(type) || !isIdentifier(type.typeName)) return false;
  const { text } = type.typeName;
  return (text === 'Array' || text === 'ReadonlyArray') && type.typeArguments?.length === 1;
}

function mayBeAbsent(element: TypeNode): boolean {
  if (isNamedTupleMember(element)) {
    const isArrayRest = element.dotDotDotToken !== undefined && isArrayLike(element.type);
    return element.questionToken !== undefined || isArrayRest;
  }
  return isOptionalTypeNode(element) || (isRestTypeNode(element) && isArrayLike(element.type));
}

function restAllowsEmpty({ type }: ParameterDeclaration): boolean {
  if (type === undefined) return false;
  if (isTupleTypeNode(type)) return type.elements.every(mayBeAbsent);
  return isArrayLike(type);
}

const isOptional = (parameter: ParameterDeclaration): boolean =>
  parameter.questionToken !== undefined ||
  parameter.initializer !== undefined ||
  (parameter.dotDotDotToken !== undefined && restAllowsEmpty(parameter));

function takesOneClassifier(helper: HelperFunction): boolean {
  return isClassifierParameter(helper) && helper.parameters.slice(1).every(isOptional);
}

function isPlainFunction(helper: HelperFunction): boolean {
  const isAsync = helper.modifiers?.some(({ kind }) => kind === SyntaxKind.AsyncKeyword) === true;
  return !isAsync && helper.asteriskToken === undefined;
}

function isCallOf(node: Node | undefined, names: ReadonlySet<string>): boolean {
  if (node === undefined || !isCallExpression(node)) return false;
  return isIdentifier(node.expression) && names.has(node.expression.text);
}

function returnedValues(body: Node): readonly (Node | undefined)[] {
  const found: (Node | undefined)[] = [];
  const visit = (node: Node): void => {
    if (isFunctionLike(node)) return;
    if (isReturnStatement(node)) found.push(node.expression);
    forEachChild(node, visit);
  };
  forEachChild(body, visit);
  return found;
}

function returnsCallOf(body: Node, names: ReadonlySet<string>): boolean {
  if (!isBlock(body)) return isCallOf(body, names);
  const last = body.statements.at(-1);
  return (
    last !== undefined &&
    isReturnStatement(last) &&
    returnedValues(body).every((value) => isCallOf(value, names))
  );
}

function givesAirlock(file: SourceFile, helper: HelperFunction, body: Node): boolean {
  const { type } = helper;
  const fromCore = (name: string): readonly Imported[] =>
    importsOf(file, name, (module) => module === CORE_MODULE);
  if (type !== undefined) {
    if (!isTypeReferenceNode(type) || !isIdentifier(type.typeName)) return false;
    const typeName = type.typeName.text;
    const isHidden = helper.typeParameters?.some(({ name }) => name.text === typeName) === true;
    if (isHidden) return false;
    return fromCore('Airlock').some(({ local }) => local === typeName);
  }
  const declared = declaredNames(file);
  const callees = fromCore('airlock')
    .filter(({ local, isValue }) => isValue && !declared.has(local))
    .map(({ local }) => local);
  return returnsCallOf(body, new Set(callees));
}

function hasSyntaxError(text: string): boolean {
  const options = { fileName: NO_RETRY_FILE, reportDiagnostics: true };
  return (transpileModule(text, options).diagnostics?.length ?? 0) > 0;
}

export function isUsableHelper(text: string): boolean {
  if (hasSyntaxError(text)) return false;
  const file = createSourceFile(NO_RETRY_FILE, text, ScriptTarget.Latest, true);
  const helper = exportedHelper(file);
  if (helper?.body === undefined) return false;
  return (
    isPlainFunction(helper) && takesOneClassifier(helper) && givesAirlock(file, helper, helper.body)
  );
}
