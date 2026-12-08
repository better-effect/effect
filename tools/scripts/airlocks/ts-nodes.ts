import ts from 'typescript';

export function isMethodDeclaration(node: ts.Node): node is ts.MethodDeclaration {
  return ts.isMethodDeclaration(node);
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

export function isTypeNode(node: ts.Node): node is ts.TypeNode {
  return ts.isTypeNode(node);
}

export function isTypeReferenceNode(node: ts.Node): node is ts.TypeReferenceNode {
  return ts.isTypeReferenceNode(node);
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

export function isMappedTypeNode(node: ts.Node): node is ts.MappedTypeNode {
  return ts.isMappedTypeNode(node);
}

export function isComputedPropertyName(node: ts.Node): node is ts.ComputedPropertyName {
  return ts.isComputedPropertyName(node);
}
