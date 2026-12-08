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
