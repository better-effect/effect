import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { VOCABULARY_FILE } from '../vocabulary-model.ts';
import { parseVocabulary } from '../vocabulary-parse.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const TABLE_FILE = 'docs/naming/vocabulary-table.md';
const RULE_NAME = 'bound-hard-deadlines';
const OLD_NAME = 'require-abandon-after';
const DECISIONS = ['DL-78', 'DL-467'];

describe('vocabulary', () => {
  it('[BHD-1] the vocabulary list has the DL-78 row for bound-hard-deadlines', () => {
    const vocabulary = parseVocabulary(readFileSync(path.join(ROOT, VOCABULARY_FILE), 'utf8'));
    const rows = vocabulary.entries.filter(({ name }) => name === RULE_NAME);
    expect(rows).toHaveLength(1);
    expect(rows.map(({ banned }) => banned)).toStrictEqual([[OLD_NAME]]);
    for (const decision of DECISIONS) {
      expect(rows.map(({ decision: text }) => text.includes(decision))).toStrictEqual([true]);
      expect(Object.keys(vocabulary.decisions)).toContain(decision);
    }
  });

  it('[BHD-1] the generated table lists the row', () => {
    const table = readFileSync(path.join(ROOT, TABLE_FILE), 'utf8');
    const lines = table
      .split('\n')
      .filter((line) => line.includes(RULE_NAME) && line.includes('DL-78'));
    expect(lines).toHaveLength(1);
  });
});
