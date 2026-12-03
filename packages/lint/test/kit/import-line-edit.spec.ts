/*
@lint @EA-03 @Q18
Feature: kit import line edit
  importLineEdit inserts one line after the last import of a program, or at the start of a program
  without an import. It adds nothing else, so the output of the rules that use it does not change.
  LINE is "import { flip } from './migrated/flip.ts';" and "\n" is a line break.
  The fixer of these scenarios answers { range, text } for replaceTextRange(range, text).
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [LE-01] the line goes after the last import, also when the import is not first (valid)
    Given the programs "import a from 'a';\nimport b from 'b';\nrun();\n" and "run();\nimport a from 'a';\nrun();\n"
    When importLineEdit runs on each with LINE
    Then the edits are the ranges [37, 37] and [25, 25] with the text "\n" and LINE
    And the sources become "import a from 'a';\nimport b from 'b';\nLINE\nrun();\n" and "run();\nimport a from 'a';\nLINE\nrun();\n"

  Scenario: [LE-02] a program without an import gets the line at its start (valid)
    Given the program "run();\n" and the empty text
    When importLineEdit runs on each with LINE
    Then each edit is the range [0, 0] with the text LINE and "\n"
    And the sources become "LINE\nrun();\n" and "LINE\n"

  Scenario: [LE-03] a program record without a body gets the line at its start (exceptional)
    Given the record { type: "Program" }
    When importLineEdit reads it with LINE
    Then the edit is exactly the range [0, 0] with the text LINE and "\n"

  Scenario: [LE-04] code after the last import on the same line stays after the inserted line (invalid)
    Given the programs "import a from 'a'; run();\n" and "import a from 'a' // note\nrun();\n"
    When importLineEdit runs on each with LINE
    Then the edits are at the offsets 18 and 17
    And the sources become "import a from 'a';\nLINE run();\n" and "import a from 'a'\nLINE // note\nrun();\n"

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import type { Fixer, Node } from '@oxlint/plugins';
import { parse } from '../support/parse.ts';

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

type ImportLineEdit = (fixer: Fixer, program: Node, line: string) => Edit;

const LINE = "import { flip } from './migrated/flip.ts';";

const FIXER = {
  replaceTextRange: (range: readonly [number, number], text: string): Edit => ({ range, text }),
} as unknown as Fixer;

const isImportLineEdit = (value: unknown): value is ImportLineEdit => typeof value === 'function';

async function load(): Promise<ImportLineEdit> {
  const found: unknown = Reflect.get(await import('../../src/kit/edits.ts'), 'importLineEdit');
  if (!isImportLineEdit(found)) throw new Error('src/kit/edits.ts exports no importLineEdit');
  return found;
}

/** The edit for the program of `code`, and the source after it is applied. */
function run(importLineEdit: ImportLineEdit, code: string): { edit: Edit; result: string } {
  const edit = importLineEdit(FIXER, parse(code).program, LINE);
  const result = code.slice(0, edit.range[0]) + edit.text + code.slice(edit.range[1]);
  return { edit, result };
}

const after = (offset: number): Edit => ({ range: [offset, offset], text: `\n${LINE}` });

const AT_START: Edit = { range: [0, 0], text: `${LINE}\n` };

describe('importLineEdit', () => {
  it('[LE-01] the line goes after the last import, also when the import is not first', async () => {
    const importLineEdit = await load();
    expect(run(importLineEdit, "import a from 'a';\nimport b from 'b';\nrun();\n")).toEqual({
      edit: after(37),
      result: `import a from 'a';\nimport b from 'b';\n${LINE}\nrun();\n`,
    });
    expect(run(importLineEdit, "run();\nimport a from 'a';\nrun();\n")).toEqual({
      edit: after(25),
      result: `run();\nimport a from 'a';\n${LINE}\nrun();\n`,
    });
  });

  it('[LE-02] a program without an import gets the line at its start', async () => {
    const importLineEdit = await load();
    expect(run(importLineEdit, 'run();\n')).toEqual({
      edit: AT_START,
      result: `${LINE}\nrun();\n`,
    });
    expect(run(importLineEdit, '')).toEqual({ edit: AT_START, result: `${LINE}\n` });
  });

  it('[LE-03] a program record without a body gets the line at its start', async () => {
    const importLineEdit = await load();
    expect(importLineEdit(FIXER, { type: 'Program' } as unknown as Node, LINE)).toEqual(AT_START);
  });

  it('[LE-04] code after the last import on the same line stays after the inserted line', async () => {
    const importLineEdit = await load();
    expect(run(importLineEdit, "import a from 'a'; run();\n")).toEqual({
      edit: after(18),
      result: `import a from 'a';\n${LINE} run();\n`,
    });
    expect(run(importLineEdit, "import a from 'a' // note\nrun();\n")).toEqual({
      edit: after(17),
      result: `import a from 'a'\n${LINE} // note\nrun();\n`,
    });
  });
});
