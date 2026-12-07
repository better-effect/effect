import {
  ScriptTarget,
  createSourceFile,
  isCallExpression,
  isIdentifier,
  isSourceFile,
} from 'typescript';
import type { CallExpression, Node, SourceFile } from 'typescript';
import { NamedError } from '@better-effect/core';
import type { UndeclaredUse } from '@better-effect/lint/internal';
import { refuse } from '../../src/airlocks/refuse.ts';

class UseSiteError extends NamedError('UseSiteError')<{ readonly message: string }> {}

const USE_CALLEE = /^use\d*$/;

export const parsedSource = (text: string): SourceFile =>
  createSourceFile('src/a.ts', text, ScriptTarget.ES2022, true);

function useCallWith(file: SourceFile, needle: string): CallExpression | undefined {
  const visit = (node: Node): CallExpression | undefined => {
    const matches =
      isCallExpression(node) &&
      isIdentifier(node.expression) &&
      USE_CALLEE.test(node.expression.text) &&
      node.arguments[0]?.getText(file).includes(needle) === true;
    return matches ? node : node.forEachChild(visit);
  };
  return visit(file);
}

function owningOp(node: Node): CallExpression | undefined {
  if (isSourceFile(node)) return undefined;
  const isOp =
    isCallExpression(node) &&
    isCallExpression(node.expression) &&
    isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'op';
  return isOp ? node : owningOp(node.parent);
}

export function useItem(
  file: SourceFile,
  needle: string,
  kind: UndeclaredUse['kind'],
  name: string,
): UndeclaredUse {
  const callNode = useCallWith(file, needle);
  const opNode = callNode === undefined ? undefined : owningOp(callNode.parent);
  if (callNode === undefined || opNode === undefined)
    return refuse(new UseSiteError({ message: `no use call of an op holds ${needle}` }));
  return { kind, name, callNode, opNode };
}
