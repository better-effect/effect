import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { VOCABULARY_FILE } from '../vocabulary-model.ts';
import { parseVocabulary } from '../vocabulary-parse.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const TABLE_FILE = 'docs/naming/vocabulary-table.md';
const RULE_NAME = 'no-untyped-failure';
const DECISION = 'DL-452';

describe('vocabulary', () => {
  it('[NUF-28] the vocabulary list has the DL-452 row for no-untyped-failure', () => {
    const vocabulary = parseVocabulary(readFileSync(path.join(ROOT, VOCABULARY_FILE), 'utf8'));
    const rows = vocabulary.entries.filter(({ name }) => name === RULE_NAME);
    expect(rows).toHaveLength(1);
    expect(rows.map(({ decision }) => decision.includes(DECISION))).toStrictEqual([true]);
    expect(rows.map(({ banned }) => banned)).toStrictEqual([[]]);
    expect(Object.keys(vocabulary.decisions)).toContain(DECISION);
  });

  it('[NUF-28] the generated table lists the row', () => {
    const table = readFileSync(path.join(ROOT, TABLE_FILE), 'utf8');
    const lines = table
      .split('\n')
      .filter((line) => line.includes(RULE_NAME) && line.includes(DECISION));
    expect(lines).toHaveLength(1);
  });
});
