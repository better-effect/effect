import type { SourceCode } from '@oxlint/plugins';
import { emittedName } from '../../kit/emitted-names.ts';
import { asNode, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { withOpName } from '../../kit/op-naming.ts';

export interface TextEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

interface SucceedSite {
  readonly sourceCode: SourceCode;
  readonly calleeRange: readonly [number, number];
  readonly thunk: NodeRecord;
  readonly opName: string;
}

function isPlainThunk(thunk: NodeRecord): boolean {
  return (
    thunk['type'] === 'ArrowFunctionExpression' &&
    thunk['async'] !== true &&
    nodesOf(thunk['params']).length === 0
  );
}

function bodyText(sourceCode: SourceCode, thunk: NodeRecord): string {
  const text = sourceCode.getText(asNode(thunk));
  if (isPlainThunk(thunk)) return `async ${text}`;
  const isName = thunk['type'] === 'Identifier' || thunk['type'] === 'MemberExpression';
  return `async () => ${isName ? text : `(${text})`}()`;
}

export function orElseSucceedEdits(site: SucceedSite): readonly TextEdit[] {
  const { sourceCode, calleeRange, thunk, opName } = site;
  const op = withOpName(
    `${emittedName(sourceCode, 'op')}()(${bodyText(sourceCode, thunk)})`,
    opName,
  );
  return [
    { range: calleeRange, text: emittedName(sourceCode, 'orElse') },
    { range: rangeOf(thunk), text: `() => ${op}` },
  ];
}
