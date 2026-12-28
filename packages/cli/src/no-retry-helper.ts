import type {
  ArrowFunction,
  BindingElement,
  ClassLikeDeclaration,
  CompilerHost,
  EnumDeclaration,
  Expression,
  FunctionDeclaration,
  FunctionExpression,
  Identifier,
  ImportDeclaration,
  ImportSpecifier,
  ModuleDeclaration,
  Node,
  ObjectType,
  ParameterDeclaration,
  SourceFile,
  Statement,
  Type,
  TypeChecker,
  TypeParameter,
  TypeReference,
  TupleTypeReference,
  TypeNode,
  VariableDeclaration,
  VariableStatement,
} from 'typescript';
import {
  NodeFlags,
  ObjectFlags,
  ScriptTarget,
  SymbolFlags,
  SyntaxKind,
  TypeFlags,
  createProgram,
  createSourceFile,
  forEachChild,
  isArrowFunction,
  isArrayTypeNode,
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
  isImportSpecifier,
  isModuleDeclaration,
  isNamedExports,
  isNamedImports,
  isNamedTupleMember,
  isOptionalTypeNode,
  isParenthesizedExpression,
  isParenthesizedTypeNode,
  isParameter,
  isRestTypeNode,
  isReturnStatement,
  isStringLiteral,
  isTypeAliasDeclaration,
  isTypeOperatorNode,
  isTypeReferenceNode,
  isTupleTypeNode,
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

function unwrapped(type: TypeNode): TypeNode {
  return isParenthesizedTypeNode(type) ? unwrapped(type.type) : type;
}

const isOpenType = (type: Type, checker: TypeChecker): boolean =>
  type === checker.getUnknownType() || type === checker.getAnyType();

function takesAnyResult(
  result: Type,
  parameters: readonly TypeParameter[],
  checker: TypeChecker,
): boolean {
  if (isOpenType(result, checker)) return true;
  return parameters.some((parameter) => {
    if (parameter !== result) return false;
    const constraint = checker.getBaseConstraintOfType(parameter);
    return constraint === undefined || isOpenType(constraint, checker);
  });
}

function takesGeneratedClassifier(
  type: Type,
  parameters: readonly TypeParameter[],
  checker: TypeChecker,
): boolean {
  const signatures = type.getCallSignatures();
  const [signature] = signatures;
  if (signatures.length !== 1 || signature === undefined) return false;
  if (signature.typeParameters !== undefined || signature.thisParameter !== undefined) return false;
  if (type.getProperties().some((property) => (property.flags & SymbolFlags.Optional) === 0)) {
    return false;
  }
  const [cause] = signature.parameters;
  if (cause === undefined || !isOpenType(checker.getTypeOfSymbol(cause), checker)) return false;
  const parameter = cause.valueDeclaration;
  return (
    parameter !== undefined &&
    isParameter(parameter) &&
    isPositional(parameter) &&
    takesAnyResult(signature.getReturnType(), parameters, checker)
  );
}

function isClassifierParameter(helper: HelperFunction, checker: TypeChecker): boolean {
  const [parameter] = helper.parameters;
  if (parameter === undefined || !isPositional(parameter)) return false;
  const { type, initializer } = parameter;
  if (type !== undefined && !isFunctionTypeNode(unwrapped(type))) return false;
  const source = type ?? initializer;
  return (
    source === undefined ||
    takesGeneratedClassifier(
      checker.getTypeAtLocation(source),
      (helper.typeParameters ?? []).map(
        ({ name }) => checker.getTypeAtLocation(name) as TypeParameter,
      ),
      checker,
    )
  );
}

function semanticRestAllowsEmpty(type: Type, seen: readonly Type[] = []): boolean {
  if (seen.includes(type)) return false;
  const nested = [...seen, type];
  if ((type.flags & TypeFlags.Union) !== 0) {
    return (type as Type & { readonly types: readonly Type[] }).types.some((part) =>
      semanticRestAllowsEmpty(part, nested),
    );
  }
  if ((type.flags & TypeFlags.Object) === 0) return false;
  const object = type as ObjectType;
  if ((object.objectFlags & ObjectFlags.Tuple) !== 0) {
    return (type as TupleTypeReference).target.minLength === 0;
  }
  if ((object.objectFlags & ObjectFlags.Reference) !== 0) {
    const target = (type as TypeReference).target;
    const name = target.symbol?.getName();
    return name === 'Array' || name === 'ReadonlyArray';
  }
  return false;
}

function mayBeAbsent(type: TypeNode, checker: TypeChecker, seen: readonly TypeNode[]): boolean {
  if (isNamedTupleMember(type)) {
    if (type.questionToken !== undefined) return true;
    return type.dotDotDotToken !== undefined && restAllowsEmpty(type.type, checker, seen);
  }
  return (
    isOptionalTypeNode(type) || (isRestTypeNode(type) && restAllowsEmpty(type.type, checker, seen))
  );
}

function restAllowsEmpty(
  type: TypeNode,
  checker: TypeChecker,
  seen: readonly TypeNode[] = [],
): boolean {
  if (semanticRestAllowsEmpty(checker.getTypeFromTypeNode(type))) return true;
  if (seen.includes(type)) return false;
  const nested = [...seen, type];
  const recur = (inner: TypeNode): boolean => restAllowsEmpty(inner, checker, nested);
  if (isArrayTypeNode(type)) return true;
  if (isParenthesizedTypeNode(type)) return recur(type.type);
  if (isTypeOperatorNode(type)) {
    return type.operator === SyntaxKind.ReadonlyKeyword && recur(type.type);
  }
  if (isTupleTypeNode(type)) {
    return type.elements.every((element) => mayBeAbsent(element, checker, nested));
  }
  if (!isTypeReferenceNode(type) || !isIdentifier(type.typeName)) return false;
  const { text } = type.typeName;
  const local = checker.resolveName(text, type, SymbolFlags.Type | SymbolFlags.Alias, true);
  if (local === undefined) {
    return (text === 'Array' || text === 'ReadonlyArray') && type.typeArguments?.length === 1;
  }
  const alias = local.declarations?.find(isTypeAliasDeclaration);
  return alias !== undefined && recur(alias.type);
}

function isOptional(parameter: ParameterDeclaration, checker: TypeChecker): boolean {
  if (parameter.questionToken !== undefined || parameter.initializer !== undefined) return true;
  const { dotDotDotToken, type } = parameter;
  return dotDotDotToken !== undefined && type !== undefined && restAllowsEmpty(type, checker);
}

function takesOneClassifier(helper: HelperFunction, checker: TypeChecker): boolean {
  return (
    isClassifierParameter(helper, checker) &&
    helper.parameters.slice(1).every((parameter) => isOptional(parameter, checker))
  );
}

function takesOneClassifierType(type: Type, checker: TypeChecker): boolean {
  const signatures = type.getCallSignatures();
  const [signature] = signatures;
  if (signatures.length !== 1 || signature === undefined || signature.thisParameter !== undefined) {
    return false;
  }
  const [classifier] = signature.parameters;
  if (classifier === undefined) return false;
  const classifierType = checker.getTypeOfSymbol(classifier);
  const parameters = signature.typeParameters ?? [];
  return (
    takesGeneratedClassifier(classifierType, parameters, checker) &&
    signature.parameters.slice(1).every((parameter) => {
      const declaration = parameter.valueDeclaration;
      return (
        declaration !== undefined && isParameter(declaration) && isOptional(declaration, checker)
      );
    })
  );
}

function exposedConstType(helper: HelperFunction, checker: TypeChecker): boolean {
  let parent = helper.parent;
  while (parent !== undefined && !isVariableDeclaration(parent)) parent = parent.parent;
  if (parent === undefined || parent.type === undefined) return true;
  return takesOneClassifierType(checker.getTypeAtLocation(parent.name), checker);
}

function isPlainFunction(helper: HelperFunction): boolean {
  const isAsync = helper.modifiers?.some(({ kind }) => kind === SyntaxKind.AsyncKeyword) === true;
  return !isAsync && helper.asteriskToken === undefined;
}

function isCoreImport(node: Identifier, name: string, checker: TypeChecker): boolean {
  const specifier = checker.getSymbolAtLocation(node)?.declarations?.find(isImportSpecifier);
  if (specifier === undefined || importedName(specifier) !== name) return false;
  const statement = specifier.parent.parent.parent;
  if (!isImportDeclaration(statement) || moduleOf(statement) !== CORE_MODULE) return false;
  return name === 'Airlock' || (!specifier.isTypeOnly && !isTypeImport(statement));
}

function isAirlockCall(node: Node | undefined, checker: TypeChecker): boolean {
  if (node === undefined) return false;
  if (isParenthesizedExpression(node)) return isAirlockCall(node.expression, checker);
  if (!isCallExpression(node)) return false;
  let callee: Expression = node.expression;
  while (isParenthesizedExpression(callee)) callee = callee.expression;
  return isIdentifier(callee) && isCoreImport(callee, 'airlock', checker);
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

function givesAirlock(helper: HelperFunction, body: Node, checker: TypeChecker): boolean {
  if (helper.type !== undefined) {
    const type = unwrapped(helper.type);
    return (
      isTypeReferenceNode(type) &&
      isIdentifier(type.typeName) &&
      isCoreImport(type.typeName, 'Airlock', checker)
    );
  }
  if (!isBlock(body)) return isAirlockCall(body, checker);
  const last = body.statements.at(-1);
  return (
    last !== undefined &&
    isReturnStatement(last) &&
    returnedValues(body).every((value) => isAirlockCall(value, checker))
  );
}

function hasSyntaxError(text: string): boolean {
  const options = { fileName: NO_RETRY_FILE, reportDiagnostics: true };
  return (transpileModule(text, options).diagnostics?.length ?? 0) > 0;
}

export function isUsableHelper(text: string): boolean {
  if (hasSyntaxError(text)) return false;
  const file = createSourceFile(`/${NO_RETRY_FILE}`, text, ScriptTarget.Latest, true);
  const helper = exportedHelper(file);
  if (helper?.body === undefined || !isPlainFunction(helper)) return false;
  const checker = checkerOf(file);
  return (
    takesOneClassifier(helper, checker) &&
    exposedConstType(helper, checker) &&
    givesAirlock(helper, helper.body, checker)
  );
}
