import { rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Range to delete so the import no longer binds `specifier`: the whole declaration (with its line break) when it is the only specifier. */
export function importRemoval(
  declaration: NodeRecord,
  specifier: NodeRecord,
  source: string,
): readonly [number, number] {
  const all = declaration['specifiers'] as readonly NodeRecord[];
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
