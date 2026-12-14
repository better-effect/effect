import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { compatDeprecatedText, compatMarker, compatTable } from '../../src/compat/table.ts';
import { guideUrl } from '../../src/mapping.ts';

const PIECE_IDS = [
  'sequential-concurrency',
  'airlock-no-retry',
  'build-not-retried',
  'fixed-window',
  'wire-tag',
  'tag-kind-codec',
  'unbounded-capacity',
  'unbounded-retry',
];

const EXPECTED_EMITTERS: Readonly<Record<string, string>> = {
  'sequential-concurrency': 'packages/lint/src/rules/migrate-concurrency/options.ts',
  'airlock-no-retry': 'packages/lint/src/kit/airlock-text.ts',
  'build-not-retried': 'packages/lint/src/kit/wire-options.ts',
  'fixed-window': '#345',
  'wire-tag': '#348',
  'tag-kind-codec': '#1472',
  'unbounded-capacity': '#360',
  'unbounded-retry': '#357',
};

const LANDED_EMITTER_IDS = ['sequential-concurrency', 'airlock-no-retry', 'build-not-retried'];

const DECISION_PATTERN = /^(DL|SP|DV)-\d+$/;

const REPO_ROOT = resolve(import.meta.dirname, '../../../..');

const DEPRECATED_TEXT = 'kept for Effect behaviour; remove when no longer needed';

describe('compat table', () => {
  it('[DL-236] lists the eight pieces in the pinned order', () => {
    expect(compatTable().map((row) => row.id)).toEqual(PIECE_IDS);
  });

  it('[DL-236] gives each piece the rule id no-legacy- plus its piece id', () => {
    for (const row of compatTable()) {
      expect(row.ruleId).toBe(`no-legacy-${row.id}`);
    }
  });

  it('[DL-236] gives wire-tag the rule id no-legacy-wire-tag from issue 325', () => {
    const wireTag = compatTable().find((row) => row.id === 'wire-tag');
    expect(wireTag?.ruleId).toBe('no-legacy-wire-tag');
  });

  it('[DL-236] keeps every rule id unique within the table', () => {
    const ruleIds = compatTable().map((row) => row.ruleId);
    expect(new Set(ruleIds).size).toBe(ruleIds.length);
  });

  it('[DL-236] rejects a rule id that does not start with no-legacy-', () => {
    const invalid = compatTable().filter((row) => !row.ruleId.startsWith('no-legacy-'));
    expect(invalid).toEqual([]);
  });

  it('[DL-236] points each docPage at the guide anchor of its rule id', () => {
    for (const row of compatTable()) {
      expect(row.docPage).toBe(guideUrl(`rule-${row.ruleId}`));
    }
  });

  it('[DL-236] gives each piece at least one decision id', () => {
    for (const row of compatTable()) {
      expect(row.decisions.length).toBeGreaterThan(0);
    }
  });

  it('[DL-236] accepts only DL, SP or DV decision ids', () => {
    const decisions = compatTable().flatMap((row) => row.decisions);
    expect(decisions.every((decision) => DECISION_PATTERN.test(decision))).toBe(true);
    expect(DECISION_PATTERN.test('XX-1')).toBe(false);
  });

  it('[DL-236] names the expected emitter of each piece', () => {
    for (const row of compatTable()) {
      expect(row.emitter).toBe(EXPECTED_EMITTERS[row.id]);
    }
  });

  it('[DL-236] finds each landed emitter file in the repository', () => {
    for (const id of LANDED_EMITTER_IDS) {
      const row = compatTable().find((candidate) => candidate.id === id);
      expect(existsSync(resolve(REPO_ROOT, row?.emitter ?? ''))).toBe(true);
    }
  });

  it('[DL-236] refuses an emitter that is neither a file path nor an issue reference', () => {
    const bad = compatTable().filter(
      (row) => !row.emitter.startsWith('packages/') && !/^#\d+$/.test(row.emitter),
    );
    expect(bad).toEqual([]);
  });

  it('[DL-236] writes a one-sentence message that ends with a full stop', () => {
    for (const row of compatTable()) {
      expect(row.message.endsWith('.')).toBe(true);
      expect(row.message.slice(0, -1).includes('. ')).toBe(false);
    }
  });

  it('[DL-236] puts the written text in backticks in each message', () => {
    for (const row of compatTable()) {
      expect(row.message).toContain(`\`${row.written}\``);
    }
  });

  it('[DL-236] tells the reader to remove or replace the piece in each message', () => {
    for (const row of compatTable()) {
      expect(/remove|replace/.test(row.message)).toBe(true);
    }
  });

  it('[DL-236] writes a one-sentence report text that ends with a full stop', () => {
    for (const row of compatTable()) {
      expect(row.reportText.endsWith('.')).toBe(true);
      expect(row.reportText.slice(0, -1).includes('. ')).toBe(false);
      expect(row.reportText).toContain(`\`${row.written}\``);
    }
  });

  it('[DL-121] returns the exact deprecated sentence of the compat marker', () => {
    expect(compatDeprecatedText()).toBe(DEPRECATED_TEXT);
  });

  it('[DL-121] builds the marker of wire-tag with its piece id', () => {
    expect(compatMarker('wire-tag')).toBe(`@deprecated ${DEPRECATED_TEXT} (compat: wire-tag)`);
  });

  it('[DL-121] returns undefined for a piece id that is not in the table', () => {
    expect(compatMarker('not-a-compat-piece')).toBeUndefined();
  });

  it('[DL-236] freezes the table itself', () => {
    expect(Object.isFrozen(compatTable())).toBe(true);
  });

  it('[DL-236] freezes each row and each decisions array', () => {
    for (const row of compatTable()) {
      expect(Object.isFrozen(row)).toBe(true);
      expect(Object.isFrozen(row.decisions)).toBe(true);
    }
  });

  it('[DL-236] throws a TypeError when a caller pushes onto a decisions array', () => {
    const [first] = compatTable();
    expect(() => Reflect.apply(Array.prototype.push, first?.decisions, ['DL-1'])).toThrow(
      TypeError,
    );
  });
});
