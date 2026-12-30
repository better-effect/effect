import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../../../../lint/src/catalogue.ts';
import {
  checkFixFormat,
  loadApiReports,
} from '../../../../lint/test/support/catalogue-fix-format.ts';

const RULE_NAME = 'strict-boolean-expressions';
const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const LITERAL_OP_NAME = "('name')";
const RENDERED_PAGES: readonly string[] = [
  'docs/migration/effect-to-better-effect.md',
  'docs/rules/lint-rules.md',
];

const fixOf = (id: string, messageId: string): string | undefined =>
  rowOf(id)?.messages[messageId]?.fix;

const linesWithLiteralName = (page: string): readonly string[] =>
  readFileSync(path.join(REPO_ROOT, page), 'utf8')
    .split('\n')
    .flatMap((line, index) =>
      line.includes(LITERAL_OP_NAME) ? [`${page}:${String(index + 1)}`] : [],
    );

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
    expect(row?.messages['found']?.what).toBe(
      'A condition relies on truthiness and can mistake an empty string or zero for a missing value, while nullable booleans and objects are allowed',
    );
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

  it('[FF-31] no fix message of the catalogue shows an op with the literal op name @DL-97', () => {
    const listed = CATALOGUE.flatMap((row) =>
      Object.entries(row.messages)
        .filter(([, message]) => message.fix.includes(LITERAL_OP_NAME))
        .map(([messageId]) => `${row.id}.${messageId}`),
    );
    expect(listed).toStrictEqual([]);
  });

  it('[FF-32] the migration guide and the rules page show no op with the literal op name @DL-97', () => {
    expect(RENDERED_PAGES.flatMap(linesWithLiteralName)).toStrictEqual([]);
  });

  it('[FF-33] the four rewritten fix messages show their descriptive op names @DL-97', () => {
    const autoOp = fixOf('migrate-combinators', 'autoOp');
    expect(fixOf('migrate-combinators', 'autoBody')).toContain("op<Spec>('loadUser')");
    expect(autoOp).toContain("op<{ errors: E }>('rejectOrder')");
    expect(autoOp).toContain("op('stopOnBadConfig')");
    expect(fixOf('migrate-gen', 'autoGen')).toContain("op<Spec>('loadUser')");
    expect(fixOf('migrate-resources', 'autoFinalizer')).toContain("op('registerCleanup')");
  });
});
