import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../../../../lint/src/catalogue.ts';
import {
  checkFixFormat,
  loadApiReports,
} from '../../../../lint/test/support/catalogue-fix-format.ts';

const RULE_NAME = 'strict-boolean-expressions';

describe('strict-boolean-expressions preset', () => {
  it('[SBP-04] the catalogue row is a built borrowed type-aware row in strict-type-checked only, with a one-action message', () => {
    const row = rowOf(RULE_NAME);
    expect(row).toMatchObject({
      kind: 'borrowed',
      status: 'built',
      needs: 'types',
      engine: 'L2',
      fix: 'none',
      severity: 'error',
      presets: ['strict-type-checked'],
    });
    expect(Object.keys(row?.messages ?? {})).toStrictEqual(['found']);
    expect(row?.messages['found']?.fix).toContain('if (items.length > 0)');
    const rows = [row].filter((entry) => entry !== undefined);
    expect(rows).toHaveLength(1);
    expect(checkFixFormat(rows, loadApiReports())).toStrictEqual([]);
  });
});

describe('catalogue fix format: the repository API reports', () => {
  it('[DL-456][FF-26] [regression] loadApiReports reads the reports of the repository packages', () => {
    const reports = loadApiReports();

    expect(reports.get('kernel')?.has('settle')).toBe(true);
    expect(reports.get('core')?.has('NamedError')).toBe(true);
    expect(reports.get('schema')?.has('decode')).toBe(true);
    expect(reports.has('ghost')).toBe(false);
  });
});

describe('catalogue fix format: the shipped catalogue', () => {
  it('[DL-456][FF-27] every message of the catalogue has one action, exact code and a valid guide link', () => {
    const listed = checkFixFormat(CATALOGUE, loadApiReports()).map(
      ({ rule, messageId, reason, detail }) =>
        `${rule}.${messageId}: ${reason}${detail === '' ? '' : ` ${detail}`}`,
    );

    expect(listed).toEqual([]);
  });
});
