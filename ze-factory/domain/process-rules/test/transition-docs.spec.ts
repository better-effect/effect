import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkMirror, parseTable, rowRules } from '../src/index.ts';
import type { DocRow } from '../src/index.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const FILES = [
  'ai-sdlc/common-knowledge/states/transition-table.md',
  'ai-sdlc/common-knowledge/states/transition-table-green-to-merge.md',
] as const;

function docRows(): readonly DocRow[] {
  return FILES.flatMap((file) => parseTable(readFileSync(path.join(ROOT, file), 'utf8'), file));
}

function withTo(key: string, to: string): readonly DocRow[] {
  return docRows().map((row) => (row.key === key ? { ...row, to } : row));
}

describe('transition table mirror: unit tests generated from this BDD description: Given the rows of the transition table files and ROW_RULES, When the mirror check compares them, Then a row whose To differs from the target of its rule is a to problem (MIR-01); the real files give no problem (MIR-02); a row with the target same is named by the word same or by a stage of its From (MIR-03)', () => {
  it('[MIR-01] a doc row whose To names another stage is a to problem (invalid)', () => {
    expect(checkMirror(withTo('plan-handoff', 'Green.'))).toStrictEqual([
      { key: 'plan-handoff', field: 'to', doc: 'green', code: 'plan-review' },
    ]);
  });

  it('[MIR-02] the real tables give no problem (valid)', () => {
    expect(checkMirror(docRows(), rowRules())).toStrictEqual([]);
  });

  it('[MIR-03] a row with the target same is named by its From: a doc To of another stage is a problem (exceptional)', () => {
    expect(checkMirror(withTo('merge-queue', 'Green.'))).toStrictEqual([
      { key: 'merge-queue', field: 'to', doc: 'green', code: 'same' },
    ]);
    expect(checkMirror(withTo('merge-queue', 'Merge, the PR waits in the queue.'))).toStrictEqual(
      [],
    );
  });
});
