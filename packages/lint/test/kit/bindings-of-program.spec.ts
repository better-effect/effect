import { describe, expect, it } from '@rstest/core';
import type { Node, SourceCode } from '@oxlint/plugins';
import { parse } from '../support/parse.ts';

type BindingsOfProgram = (sourceCode: SourceCode, root: Node) => ReadonlyMap<string, unknown>;

const isBindingsOfProgram = (value: unknown): value is BindingsOfProgram =>
  typeof value === 'function';

async function boundNames(code: string): Promise<readonly string[]> {
  const found: unknown = Reflect.get(
    await import('../../src/kit/global-bindings.ts'),
    'bindingsOfProgram',
  );
  if (!isBindingsOfProgram(found)) {
    throw new Error('src/kit/global-bindings.ts exports no bindingsOfProgram');
  }
  const parsed = parse(code);
  return [...found(parsed.sourceCode, parsed.program).keys()].sort();
}

describe('bindingsOfProgram', () => {
  it('[BP-01] imported and unbound Effect module names are bound, other unbound names are not', async () => {
    const code = "import { Effect } from 'effect';\nexport const read = [Effect, Data, Math, Foo];";
    await expect(boundNames(code)).resolves.toStrictEqual(['Data', 'Effect']);
  });

  it('[BP-02] an empty file has no binding', async () => {
    await expect(boundNames('')).resolves.toStrictEqual([]);
  });

  it('[BP-03] a name that the file declares itself is not bound', async () => {
    await expect(boundNames('const Data = 1;\nexport const read = Data;')).resolves.toStrictEqual(
      [],
    );
  });
});
