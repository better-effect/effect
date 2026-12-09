import ts from 'typescript';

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
