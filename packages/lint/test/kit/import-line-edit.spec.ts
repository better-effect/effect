import { describe, expect, it } from '@rstest/core';
import type { Fixer, Node } from '@oxlint/plugins';
import { asNode } from '../../src/kit/ast.ts';
import { fixerOf } from '../support/fakes.ts';
import { parse } from '../support/parse.ts';

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

type ImportLineEdit = (fixer: Fixer, program: Node, line: string) => Edit;

const LINE = "import { flip } from './migrated/flip.ts';";

const FIXER = fixerOf({
  replaceTextRange: (range: readonly [number, number], text: string): Edit => ({ range, text }),
});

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
    expect(importLineEdit(FIXER, asNode({ type: 'Program' }), LINE)).toEqual(AT_START);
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
