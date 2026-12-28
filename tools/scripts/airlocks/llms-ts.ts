import ts from 'typescript';

export function isParenthesizedExpression(node: ts.Node): node is ts.ParenthesizedExpression {
  return ts.isParenthesizedExpression(node);
}

export function isAsExpression(node: ts.Node): node is ts.AsExpression {
  return ts.isAsExpression(node);
}

export function isSatisfiesExpression(node: ts.Node): node is ts.SatisfiesExpression {
  return ts.isSatisfiesExpression(node);
}

export function isTypeAssertionExpression(node: ts.Node): node is ts.TypeAssertion {
  return ts.isTypeAssertionExpression(node);
}

export function isVariableDeclaration(node: ts.Node): node is ts.VariableDeclaration {
  return ts.isVariableDeclaration(node);
}

export function isNoSubstitutionTemplateLiteral(
  node: ts.Node,
): node is ts.NoSubstitutionTemplateLiteral {
  return ts.isNoSubstitutionTemplateLiteral(node);
}

export function isPrefixUnaryExpression(node: ts.Node): node is ts.PrefixUnaryExpression {
  return ts.isPrefixUnaryExpression(node);
}

export function isSpreadElement(node: ts.Node): node is ts.SpreadElement {
  return ts.isSpreadElement(node);
}

export function isShorthandPropertyAssignment(
  node: ts.Node,
): node is ts.ShorthandPropertyAssignment {
  return ts.isShorthandPropertyAssignment(node);
}

export function isSpreadAssignment(node: ts.Node): node is ts.SpreadAssignment {
  return ts.isSpreadAssignment(node);
}

export function isObjectLiteralExpression(node: ts.Node): node is ts.ObjectLiteralExpression {
  return ts.isObjectLiteralExpression(node);
}

export function isArrayLiteralExpression(node: ts.Node): node is ts.ArrayLiteralExpression {
  return ts.isArrayLiteralExpression(node);
}

export function isNewExpression(node: ts.Node): node is ts.NewExpression {
  return ts.isNewExpression(node);
}

export function isIdentifier(node: ts.Node): node is ts.Identifier {
  return ts.isIdentifier(node);
}

export function isStringLiteral(node: ts.Node): node is ts.StringLiteral {
  return ts.isStringLiteral(node);
}

export function isNumericLiteral(node: ts.Node): node is ts.NumericLiteral {
  return ts.isNumericLiteral(node);
}

export function isPropertyAccessExpression(node: ts.Node): node is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(node);
}

export function isCallExpression(node: ts.Node): node is ts.CallExpression {
  return ts.isCallExpression(node);
}

export function isPropertyAssignment(node: ts.Node): node is ts.PropertyAssignment {
  return ts.isPropertyAssignment(node);
}

export function nodeFlagsOf(declaration: ts.Node): ts.NodeFlags {
  return ts.getCombinedNodeFlags(declaration);
}

export function textOf(parts: readonly ts.SymbolDisplayPart[]): string {
  return ts.displayPartsToString([...parts]);
}
