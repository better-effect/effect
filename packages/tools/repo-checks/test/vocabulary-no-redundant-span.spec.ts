import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { TABLE_FILE, VOCABULARY_FILE } from '../../../../tools/scripts/vocabulary-model.ts';
import { parseVocabulary } from '../../../../tools/scripts/vocabulary-parse.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const RULE_NAME = 'no-redundant-span';
const OLD_NAME = 'no-traced-single-op';
const DECISIONS = ['DL-65', 'DL-467'];

describe('vocabulary', () => {
  it('[SPW-06] the vocabulary list has one row for no-redundant-span that bans the old id', () => {
    const vocabulary = parseVocabulary(readFileSync(path.join(ROOT, VOCABULARY_FILE), 'utf8'));
    const rows = vocabulary.entries.filter(({ name }) => name === RULE_NAME);
    expect(rows.map(({ banned }) => banned)).toStrictEqual([[OLD_NAME]]);
    expect(rows.map(({ decision }) => decision)).toStrictEqual([DECISIONS]);
  });

  it('[SPW-07] the generated table lists the row', () => {
    const table = readFileSync(path.join(ROOT, TABLE_FILE), 'utf8');
    const rows = table.split('\n').filter((line) => line.includes(RULE_NAME));
    expect(rows.filter((line) => line.includes(OLD_NAME))).toHaveLength(1);
  });
});
