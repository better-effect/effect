import ts from 'typescript';

export function compilerOptionsFromJson(
  raw: Record<string, unknown>,
  root: string,
): ReturnType<typeof ts.convertCompilerOptionsFromJson> {
  return ts.convertCompilerOptionsFromJson(raw, root);
}

export function isMethodDeclaration(node: ts.Node): node is ts.MethodDeclaration {
  return ts.isMethodDeclaration(node);
}

export function isMethodSignature(node: ts.Node): node is ts.MethodSignature {
  return ts.isMethodSignature(node);
}

export function isConstructorDeclaration(node: ts.Node): node is ts.ConstructorDeclaration {
  return ts.isConstructorDeclaration(node);
}

export function isStringLiteral(node: ts.Node): node is ts.StringLiteral {
  return ts.isStringLiteral(node);
}

export function modifierFlagsOf(declaration: ts.Declaration): ts.ModifierFlags {
  return ts.getCombinedModifierFlags(declaration);
}

export function nameOfDeclaration(
  declaration: ts.Declaration | ts.Expression,
): ts.DeclarationName | undefined {
  return ts.getNameOfDeclaration(declaration);
}

export function isIdentifier(node: ts.Node): node is ts.Identifier {
  return ts.isIdentifier(node);
}

export function isVariableDeclaration(node: ts.Node): node is ts.VariableDeclaration {
  return ts.isVariableDeclaration(node);
}

export function isFunctionDeclaration(node: ts.Node): node is ts.FunctionDeclaration {
  return ts.isFunctionDeclaration(node);
}

export function isInterfaceDeclaration(node: ts.Node): node is ts.InterfaceDeclaration {
  return ts.isInterfaceDeclaration(node);
}

export function isTypeNode(node: ts.Node): node is ts.TypeNode {
  return ts.isTypeNode(node);
}

export function isTypeReferenceNode(node: ts.Node): node is ts.TypeReferenceNode {
  return ts.isTypeReferenceNode(node);
}

export function isImportSpecifier(node: ts.Node): node is ts.ImportSpecifier {
  return ts.isImportSpecifier(node);
}

export function isPrivateIdentifier(node: ts.Node): node is ts.PrivateIdentifier {
  return ts.isPrivateIdentifier(node);
}

export function isImportTypeNode(node: ts.Node): node is ts.ImportTypeNode {
  return ts.isImportTypeNode(node);
}

export function isUnionTypeNode(node: ts.Node): node is ts.UnionTypeNode {
  return ts.isUnionTypeNode(node);
}

export function isIntersectionTypeNode(node: ts.Node): node is ts.IntersectionTypeNode {
  return ts.isIntersectionTypeNode(node);
}

export function isParenthesizedTypeNode(node: ts.Node): node is ts.ParenthesizedTypeNode {
  return ts.isParenthesizedTypeNode(node);
}

export function isArrayTypeNode(node: ts.Node): node is ts.ArrayTypeNode {
  return ts.isArrayTypeNode(node);
}

export function isTupleTypeNode(node: ts.Node): node is ts.TupleTypeNode {
  return ts.isTupleTypeNode(node);
}

export function isNamedTupleMember(node: ts.Node): node is ts.NamedTupleMember {
  return ts.isNamedTupleMember(node);
}

export function isTypeOperatorNode(node: ts.Node): node is ts.TypeOperatorNode {
  return ts.isTypeOperatorNode(node);
}

export function isTypeAliasDeclaration(node: ts.Node): node is ts.TypeAliasDeclaration {
  return ts.isTypeAliasDeclaration(node);
}

export function isClassDeclaration(node: ts.Node): node is ts.ClassDeclaration {
  return ts.isClassDeclaration(node);
}

export function isTypeLiteralNode(node: ts.Node): node is ts.TypeLiteralNode {
  return ts.isTypeLiteralNode(node);
}

export function isPropertyDeclaration(node: ts.Node): node is ts.PropertyDeclaration {
  return ts.isPropertyDeclaration(node);
}

export function isParameter(node: ts.Node): node is ts.ParameterDeclaration {
  return ts.isParameter(node);
}

export function isClassLike(node: ts.Node): node is ts.ClassLikeDeclaration {
  return ts.isClassLike(node);
}

export function isFunctionLike(node: ts.Node): node is ts.SignatureDeclaration {
  return ts.isFunctionLike(node);
}

export function isMappedTypeNode(node: ts.Node): node is ts.MappedTypeNode {
  return ts.isMappedTypeNode(node);
}

export function isComputedPropertyName(node: ts.Node): node is ts.ComputedPropertyName {
  return ts.isComputedPropertyName(node);
}

export function forEachChildOf<T>(
  node: ts.Node,
  visit: (child: ts.Node) => T | undefined,
): T | undefined {
  return ts.forEachChild(node, visit);
}
