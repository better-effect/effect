import { notImplemented } from '@better-effect/kernel';
import type { Fix, Fixer, SourceCode } from '@oxlint/plugins';
import { nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

export function importRemoval(
  declaration: NodeRecord,
  specifier: NodeRecord,
  source: string,
): readonly [number, number] {
  const all = nodesOf(declaration['specifiers']);
  const [start, end] = rangeOf(specifier);
  if (all.length === 1) {
    const [dStart, dEnd] = rangeOf(declaration);
    let stop = dEnd;
    if (source.startsWith('\r\n', stop)) stop += 2;
    else if (source.startsWith('\n', stop)) stop += 1;
    return [dStart, stop];
  }
  const index = all.indexOf(specifier);
  const next = all[index + 1];
  if (next !== undefined) return [start, rangeOf(next)[0]];
  const previous = all[index - 1];
  return previous === undefined ? [start, end] : [rangeOf(previous)[1], end];
}

export const importRemovalFix: (
  declaration: NodeRecord,
  specifier: NodeRecord,
  sourceCode: SourceCode,
  fixer: Fixer,
) => Fix | undefined = notImplemented;
