import type ts from 'typescript';

export function isStringLiteral(node: ts.Node): node is ts.StringLiteral {
  throw notImplemented(node);
}

export function isClassDeclaration(node: ts.Node): node is ts.ClassDeclaration {
  throw notImplemented(node);
}

export function isVariableDeclaration(node: ts.Node): node is ts.VariableDeclaration {
  throw notImplemented(node);
}

export function isTypeAliasDeclaration(node: ts.Node): node is ts.TypeAliasDeclaration {
  throw notImplemented(node);
}

export function isObjectLiteralExpression(node: ts.Node): node is ts.ObjectLiteralExpression {
  throw notImplemented(node);
}

export function isInterfaceDeclaration(node: ts.Node): node is ts.InterfaceDeclaration {
  throw notImplemented(node);
}

export function isIdentifier(node: ts.Node): node is ts.Identifier {
  throw notImplemented(node);
}

export function isFunctionDeclaration(node: ts.Node): node is ts.FunctionDeclaration {
  throw notImplemented(node);
}

export function forEachChild<T>(
  node: ts.Node,
  visit: (child: ts.Node) => T | undefined,
): T | undefined {
  throw notImplemented(node, visit);
}
