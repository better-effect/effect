import type {
  Expression,
  Identifier,
  ImportDeclaration,
  ImportSpecifier,
  Node,
  ObjectType,
  ParameterDeclaration,
  Signature,
  SignatureDeclaration,
  Type,
  TypeAliasDeclaration,
  TypeChecker,
  TypeNode,
  TypeParameter,
  TypeReference,
  TypeReferenceNode,
  TupleTypeReference,
  UnionType,
} from 'typescript';
import {
  ObjectFlags,
  ScriptTarget,
  SymbolFlags,
  SyntaxKind,
  TypeFlags,
  createSourceFile,
  forEachChild,
  isArrayTypeNode,
  isBlock,
  isCallExpression,
  isFunctionDeclaration,
  isFunctionLike,
  isFunctionTypeNode,
  isIdentifier,
  isImportDeclaration,
  isImportSpecifier,
  isNamedTupleMember,
  isOptionalTypeNode,
  isParenthesizedExpression,
  isParenthesizedTypeNode,
  isParameter,
  isRestTypeNode,
  isReturnStatement,
  isStringLiteral,
  isTypeAliasDeclaration,
  isUnionTypeNode,
  isTypeOperatorNode,
  isTypeReferenceNode,
  isTupleTypeNode,
  isVariableDeclaration,
  transpileModule,
} from 'typescript';
import { checkerOf, exportedHelper, NO_RETRY_FILE } from './no-retry-helper-discovery.ts';
import type { HelperFunction } from './no-retry-helper-discovery.ts';

export {
  checkerOf,
  helperNamesIn,
  NO_RETRY_FILE,
  NO_RETRY_NAME,
} from './no-retry-helper-discovery.ts';
export type { HelperFunction } from './no-retry-helper-discovery.ts';

export const NO_RETRY_TEXT = `import { airlock } from '@better-effect/core';
import type { Airlock } from '@better-effect/core';

export function noRetryAirlock<E>(classify: (thrown: unknown) => E): Airlock<E> {
  return airlock({ classify, retryOnError: false });
}
`;

const CORE_MODULE = '@better-effect/core';
const moduleOf = ({ moduleSpecifier }: ImportDeclaration): string =>
  isStringLiteral(moduleSpecifier) ? moduleSpecifier.text : '';

const isTypeImport = (statement: ImportDeclaration): boolean =>
  statement.importClause?.phaseModifier === SyntaxKind.TypeKeyword;

const importedName = (specifier: ImportSpecifier): string =>
  (specifier.propertyName ?? specifier.name).text;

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
  return (
    signatures.length === 1 &&
    signature !== undefined &&
    propertiesAreOptional(type) &&
    hasGeneratedClassifierSignature(signature, parameters, checker)
  );
}

function hasGeneratedClassifierSignature(
  signature: Signature,
  parameters: readonly TypeParameter[],
  checker: TypeChecker,
): boolean {
  if (signature.typeParameters !== undefined || signature.thisParameter !== undefined) return false;
  const [cause] = signature.parameters;
  if (cause === undefined || !isOpenType(checker.getTypeOfSymbol(cause), checker)) return false;
  const declaration = cause.valueDeclaration;
  return (
    declaration !== undefined &&
    isParameter(declaration) &&
    isPositional(declaration) &&
    takesAnyResult(signature.getReturnType(), parameters, checker)
  );
}

function propertiesAreOptional(type: Type): boolean {
  return type.getProperties().every((property) => (property.flags & SymbolFlags.Optional) !== 0);
}

function isTypeParameter(type: Type): type is TypeParameter {
  return (type.flags & TypeFlags.TypeParameter) !== 0;
}

function typeParameterAt(node: Node, checker: TypeChecker): TypeParameter | undefined {
  const type = checker.getTypeAtLocation(node);
  return isTypeParameter(type) ? type : undefined;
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
      (helper.typeParameters ?? []).flatMap(({ name }) => {
        const typeParameter = typeParameterAt(name, checker);
        return typeParameter === undefined ? [] : [typeParameter];
      }),
      checker,
    )
  );
}

function isUnionType(type: Type): type is UnionType {
  return (type.flags & TypeFlags.Union) !== 0;
}

function isObjectType(type: Type): type is ObjectType {
  return (type.flags & TypeFlags.Object) !== 0;
}

function isTupleReference(type: ObjectType): type is TupleTypeReference {
  return (type.objectFlags & ObjectFlags.Tuple) !== 0;
}

function isReferenceType(type: ObjectType): type is TypeReference {
  return (type.objectFlags & ObjectFlags.Reference) !== 0;
}

function isArrayType(type: TypeReference): boolean {
  const target: { readonly symbol?: { readonly getName: () => string } } = type.target;
  const name = target.symbol?.getName();
  return name === 'Array' || name === 'ReadonlyArray';
}

function semanticRestAllowsEmpty(type: Type, seen: readonly Type[] = []): boolean {
  if (seen.includes(type)) return false;
  const nested = [...seen, type];
  if (isUnionType(type)) return type.types.every((part) => semanticRestAllowsEmpty(part, nested));
  if (!isObjectType(type)) return false;
  if (isTupleReference(type)) return type.target.minLength === 0;
  return isReferenceType(type) && isArrayType(type);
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

function aliasTypeArgument(
  alias: TypeAliasDeclaration,
  type: TypeReferenceNode,
): TypeNode | undefined {
  const aliasType = unwrapped(alias.type);
  if (!isTypeReferenceNode(aliasType) || !isIdentifier(aliasType.typeName)) return undefined;
  const name = aliasType.typeName.text;
  const index = alias.typeParameters?.findIndex(
    ({ name: parameterName }) => isIdentifier(parameterName) && parameterName.text === name,
  );
  return index === undefined || index < 0 ? undefined : type.typeArguments?.[index];
}

function referenceAllowsEmpty(
  type: TypeNode,
  checker: TypeChecker,
  nested: readonly TypeNode[],
): boolean {
  if (!isTypeReferenceNode(type) || !isIdentifier(type.typeName)) return false;
  const { text } = type.typeName;
  const local = checker.resolveName(text, type, SymbolFlags.Type | SymbolFlags.Alias, true);
  if (local === undefined) {
    return (text === 'Array' || text === 'ReadonlyArray') && type.typeArguments?.length === 1;
  }
  const alias = local.declarations?.find(isTypeAliasDeclaration);
  if (alias === undefined) return false;
  const replacement = aliasTypeArgument(alias, type);
  if (replacement !== undefined) return restAllowsEmpty(replacement, checker, nested);
  return restAllowsEmpty(alias.type, checker, nested);
}

function syntaxRestAllowsEmpty(
  type: TypeNode,
  checker: TypeChecker,
  nested: readonly TypeNode[],
): boolean {
  if (isArrayTypeNode(type)) return true;
  if (isParenthesizedTypeNode(type)) return restAllowsEmpty(type.type, checker, nested);
  if (isTypeOperatorNode(type)) {
    return (
      type.operator === SyntaxKind.ReadonlyKeyword && restAllowsEmpty(type.type, checker, nested)
    );
  }
  if (isTupleTypeNode(type))
    return type.elements.every((element) => mayBeAbsent(element, checker, nested));
  if (isUnionTypeNode(type))
    return type.types.every((part) => restAllowsEmpty(part, checker, nested));
  return referenceAllowsEmpty(type, checker, nested);
}

function restAllowsEmpty(
  type: TypeNode,
  checker: TypeChecker,
  seen: readonly TypeNode[] = [],
): boolean {
  if (semanticRestAllowsEmpty(checker.getTypeFromTypeNode(type))) return true;
  if (seen.includes(type)) return false;
  return syntaxRestAllowsEmpty(type, checker, [...seen, type]);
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
  if (!exposedReturnIsAirlock(signature.getDeclaration(), checker)) return false;
  const classifierType = checker.getTypeOfSymbol(classifier);
  const parameters = signature.typeParameters ?? [];
  return (
    takesGeneratedClassifier(classifierType, parameters, checker) &&
    signature.parameters.slice(1).every((parameter) => {
      const parameterDeclaration = parameter.valueDeclaration;
      return (
        parameterDeclaration !== undefined &&
        isParameter(parameterDeclaration) &&
        isOptional(parameterDeclaration, checker)
      );
    })
  );
}

function airlockTypeNode(
  type: TypeNode,
  checker: TypeChecker,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  const node = unwrapped(type);
  if (!isTypeReferenceNode(node) || !isIdentifier(node.typeName)) return false;
  if (isCoreImport(node.typeName, 'Airlock', checker)) return true;
  const name = node.typeName.text;
  if (seen.has(name)) return false;
  const symbol = checker.resolveName(name, node, SymbolFlags.Type | SymbolFlags.Alias, true);
  const alias = symbol?.declarations?.find(isTypeAliasDeclaration);
  return alias !== undefined && airlockTypeNode(alias.type, checker, new Set([...seen, name]));
}

function exposedReturnIsAirlock(declaration: SignatureDeclaration, checker: TypeChecker): boolean {
  const result = declaration.type;
  return result !== undefined && airlockTypeNode(result, checker);
}

function exposedConstType(helper: HelperFunction, checker: TypeChecker): boolean {
  if (isFunctionDeclaration(helper)) return true;
  let parent = helper.parent;
  while (!isVariableDeclaration(parent)) parent = parent.parent;
  if (parent.type === undefined) return true;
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
