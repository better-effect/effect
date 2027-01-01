import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { VOCABULARY_FILE } from '../vocabulary-model.ts';
import { parseVocabulary } from '../vocabulary-parse.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const TABLE_FILE = 'docs/naming/vocabulary-table.md';
const NAME = 'Severity';
const BANNED = 'RuleLevel';
const DECISION = 'DL-157';

describe('vocabulary severity', () => {
  it('[VSV-01] the vocabulary list has one Severity row that bans RuleLevel', () => {
    const vocabulary = parseVocabulary(readFileSync(path.join(ROOT, VOCABULARY_FILE), 'utf8'));
    const rows = vocabulary.entries.filter(({ name }) => name === NAME);
    expect(rows).toHaveLength(1);
    expect(rows.map(({ banned }) => banned.includes(BANNED))).toStrictEqual([true]);
    expect(rows.map(({ decision }) => decision.includes(DECISION))).toStrictEqual([true]);
    expect(Object.keys(vocabulary.decisions)).toContain(DECISION);
  });

  it('[VSV-02] the generated table lists the Severity row', () => {
    const table = readFileSync(path.join(ROOT, TABLE_FILE), 'utf8');
    const lines = table
      .split('\n')
      .filter((line) => line.includes(NAME) && line.includes(BANNED) && line.includes(DECISION));
    expect(lines).toHaveLength(1);
  });
});
