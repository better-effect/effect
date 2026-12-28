import { describe, expect, it } from '@rstest/core';
import { parse } from '../support/parse.ts';
import { bindingsOfProgram } from '../../src/kit/global-bindings.ts';

function boundNames(code: string): readonly string[] {
  const parsed = parse(code);
  return [...bindingsOfProgram(parsed.sourceCode, parsed.program).keys()].toSorted();
}

describe('bindingsOfProgram', () => {
  it('[BP-01] imported and unbound Effect module names are bound, other unbound names are not', () => {
    const code = "import { Effect } from 'effect';\nexport const read = [Effect, Data, Math, Foo];";
    expect(boundNames(code)).toStrictEqual(['Data', 'Effect']);
  });

  it('[BP-02] an empty file has no binding', () => {
    expect(boundNames('')).toStrictEqual([]);
  });

  it('[BP-03] a name that the file declares itself is not bound', () => {
    expect(boundNames('const Data = 1;\nexport const read = Data;')).toStrictEqual([]);
  });
});
