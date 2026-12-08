import { notImplemented } from '@better-effect/kernel';
import type ts from 'typescript';

export function isStringLiteral(node: ts.Node): node is ts.StringLiteral {
  return notImplemented.call(node);
}

export function isClassDeclaration(node: ts.Node): node is ts.ClassDeclaration {
  return notImplemented.call(node);
}

export function isVariableDeclaration(node: ts.Node): node is ts.VariableDeclaration {
  return notImplemented.call(node);
}

export function isTypeAliasDeclaration(node: ts.Node): node is ts.TypeAliasDeclaration {
  return notImplemented.call(node);
}

export function isObjectLiteralExpression(node: ts.Node): node is ts.ObjectLiteralExpression {
  return notImplemented.call(node);
}

export function isInterfaceDeclaration(node: ts.Node): node is ts.InterfaceDeclaration {
  return notImplemented.call(node);
}

export function isIdentifier(node: ts.Node): node is ts.Identifier {
  return notImplemented.call(node);
}

export function isFunctionDeclaration(node: ts.Node): node is ts.FunctionDeclaration {
  return notImplemented.call(node);
}

export const forEachChild: <T>(
  node: ts.Node,
  visit: (child: ts.Node) => T | undefined,
) => T | undefined = notImplemented;
