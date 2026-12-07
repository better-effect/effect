import ts from 'typescript';

export function isMethodDeclaration(node: ts.Node): node is ts.MethodDeclaration {
  return ts.isMethodDeclaration(node);
}

export function isConstructorDeclaration(node: ts.Node): node is ts.ConstructorDeclaration {
  return ts.isConstructorDeclaration(node);
}

export function modifierFlagsOf(declaration: ts.Declaration): ts.ModifierFlags {
  return ts.getCombinedModifierFlags(declaration);
}

export function nameOfDeclaration(
  declaration: ts.Declaration | ts.Expression,
): ts.DeclarationName | undefined {
  return ts.getNameOfDeclaration(declaration);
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

export function isTypeReferenceNode(node: ts.Node): node is ts.TypeReferenceNode {
  return ts.isTypeReferenceNode(node);
}

export function isImportSpecifier(node: ts.Node): node is ts.ImportSpecifier {
  return ts.isImportSpecifier(node);
}

export function isPrivateIdentifier(node: ts.Node): node is ts.PrivateIdentifier {
  return ts.isPrivateIdentifier(node);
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

export function isComputedPropertyName(node: ts.Node): node is ts.ComputedPropertyName {
  return ts.isComputedPropertyName(node);
}

export function forEachChildOf<T>(
  node: ts.Node,
  visit: (child: ts.Node) => T | undefined,
): T | undefined {
  return ts.forEachChild(node, visit);
}
