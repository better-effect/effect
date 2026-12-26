import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const VOCABULARY_FILE = 'tools/scripts/vocabulary.json';
const TABLE_FILE = 'docs/naming/vocabulary-table.md';
const RULE_NAME = 'no-unbounded-retry';
const DECISION = 'DL-463';

function readText(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

function readVocabulary(): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readText(VOCABULARY_FILE));
  if (!isRecord(parsed)) assert.fail(`${VOCABULARY_FILE} is not a JSON object`);
  return parsed;
}

describe('[no-unbounded-retry] the vocabulary names the rule', () => {
  it('[NUR-18] the vocabulary list has one DL-463 row for no-unbounded-retry with no banned word', () => {
    const { decisions, entries } = readVocabulary();
    const rows: readonly unknown[] = Array.isArray(entries)
      ? entries.filter((entry: unknown) => isRecord(entry) && entry['name'] === RULE_NAME)
      : [];
    expect(rows).toHaveLength(1);
    expect(rows).toMatchObject([{ decision: DECISION, banned: [] }]);
    expect(isRecord(decisions) ? Object.keys(decisions) : []).toContain(DECISION);
  });

  it('[NUR-19] the generated table has one line for the rule', () => {
    const lines = readText(TABLE_FILE)
      .split('\n')
      .filter((line) => line.includes(RULE_NAME) && line.includes(DECISION));
    expect(lines).toHaveLength(1);
  });
});
