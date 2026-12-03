/*
@lint @EA-03 @Q18
Feature: kit bindings of a program
  bindingsOfProgram reads the Effect bindings of a program from the node that a Program visitor gets:
  the imported names and the unbound names of Effect modules.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [BP-01] imported and unbound Effect module names are bound, other unbound names are not (valid)
    Given a file that imports Effect from "effect" and reads the unbound names Data, Math and Foo
    When bindingsOfProgram reads its program node
    Then the bound names are exactly Effect and Data

  Scenario: [BP-02] an empty file has no binding (exceptional)
    Given an empty file
    When bindingsOfProgram reads its program node
    Then there is no bound name

  Scenario: [BP-03] a name that the file declares itself is not bound (invalid)
    Given a file that declares "const Data = 1" and reads Data
    When bindingsOfProgram reads its program node
    Then there is no bound name

Unit tests are generated from this BDD description.
*/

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
    await expect(boundNames(code)).resolves.toEqual(['Data', 'Effect']);
  });

  it('[BP-02] an empty file has no binding', async () => {
    await expect(boundNames('')).resolves.toEqual([]);
  });

  it('[BP-03] a name that the file declares itself is not bound', async () => {
    await expect(boundNames('const Data = 1;\nexport const read = Data;')).resolves.toEqual([]);
  });
});
