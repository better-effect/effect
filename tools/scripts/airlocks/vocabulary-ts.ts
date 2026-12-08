import ts from 'typescript';

export function isStringLiteral(node: ts.Node): node is ts.StringLiteral {
  return ts.isStringLiteral(node);
}

export function isClassDeclaration(node: ts.Node): node is ts.ClassDeclaration {
  return ts.isClassDeclaration(node);
}

export function isVariableDeclaration(node: ts.Node): node is ts.VariableDeclaration {
  return ts.isVariableDeclaration(node);
}

export function isTypeAliasDeclaration(node: ts.Node): node is ts.TypeAliasDeclaration {
  return ts.isTypeAliasDeclaration(node);
}

export function isObjectLiteralExpression(node: ts.Node): node is ts.ObjectLiteralExpression {
  return ts.isObjectLiteralExpression(node);
}

export function isInterfaceDeclaration(node: ts.Node): node is ts.InterfaceDeclaration {
  return ts.isInterfaceDeclaration(node);
}

export function isIdentifier(node: ts.Node): node is ts.Identifier {
  return ts.isIdentifier(node);
}

export function isFunctionDeclaration(node: ts.Node): node is ts.FunctionDeclaration {
  return ts.isFunctionDeclaration(node);
}

export function forEachChild<T>(
  node: ts.Node,
  visit: (child: ts.Node) => T | undefined,
): T | undefined {
  return ts.forEachChild(node, visit);
}

export function parseTsxSource(fileName: string, code: string): ts.SourceFile {
  return ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
