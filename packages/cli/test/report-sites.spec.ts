import { describe, expect, it } from '@rstest/core';
import { loadGeneratedNames, loadMappingTable } from '../src/mapping-table.ts';
import type { MappingTable } from '../src/mapping-table.ts';
import { buildReport, validateReport } from '../src/report.ts';
import type { MappingRow } from '../src/report-model.ts';
import { UNMAPPED_GROUP, resolveSite } from '../src/report-sites.ts';
import type { GeneratedNameRow } from '../src/report-sites.ts';
import type { SiteDraft } from '../src/types.ts';
import { parts } from './support/report-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';

const DRAFT: SiteDraft = {
  rule: 'migrate-run',
  messageID: 'direct',
  file: 'src/a.ts',
  line: 3,
  column: 7,
  key: 'Effect.runPromise',
  message: 'Effect.runPromise is run; see `run`',
};

const ROW_RUN: MappingRow = {
  group: 'MG-01',
  outcome: 'exact',
  confidence: 'high',
  semantics: ['SP-01'],
  decisions: [],
  target: '@better-effect/core',
  introduces: ['run'],
  row: { id: 'Effect.runPromise', ref: 'core.md' },
};

const ROW_PIPE: MappingRow = {
  ...ROW_RUN,
  target: 'platform',
  introduces: [],
  row: { id: 'Function.pipe', ref: '' },
};

const ROW_LOG: MappingRow = {
  ...ROW_RUN,
  group: 'MG-16',
  introduces: ['consoleLogger'],
  row: { id: 'Logger.layer', ref: '' },
};

const TABLE: MappingTable = {
  hash: 'abc12345',
  rows: new Map([
    ['Effect.runPromise', ROW_RUN],
    ['Function.pipe', ROW_PIPE],
    ['Logger.layer', ROW_LOG],
  ]),
};

const GENERATED: readonly GeneratedNameRow[] = [
  { name: 'consoleLogger', module: 'src/migrated/log.ts', typeOnly: false },
  { name: 'MigratedLogger', module: 'src/migrated/log.ts', typeOnly: true },
];

describe('[report sites from mapping rows] (T-1002)', () => {
  it('[report-sites] a site takes group, outcome, confidence and target from the row of its key', () => {
    const { site, row } = resolveSite(DRAFT, 'applied', TABLE, GENERATED);
    expect(row).toStrictEqual(ROW_RUN);
    expect(row.group).not.toBe(UNMAPPED_GROUP);
    expect(site.key).toBe('Effect.runPromise');
    expect(site.from.module).toBe('Effect.runPromise');
    expect(site.to).toStrictEqual({ kind: 'better-effect', module: '@better-effect/core' });
    expect(site.fallback).toBeUndefined();
    expect([site.file, site.line, site.column]).toStrictEqual(['src/a.ts', 3, 7]);
  });

  it('[report-sites] a row with target platform becomes a native site', () => {
    const { site } = resolveSite({ ...DRAFT, key: 'Function.pipe' }, 'applied', TABLE, GENERATED);
    expect(site.to.kind).toBe('native');
  });

  it('[report-sites] a site that introduces a generated name is a generated target and is counted', () => {
    const draft: SiteDraft = { ...DRAFT, rule: 'migrate-logging', key: 'Logger.layer' };
    const { site, row } = resolveSite(draft, 'applied', TABLE, GENERATED);
    expect(site.to).toStrictEqual({
      kind: 'generated',
      module: 'src/migrated/log.ts',
      name: 'consoleLogger',
    });
    const report = buildReport({
      ...parts(),
      sites: [site],
      mapping: { 'Logger.layer': row },
      files: [{ file: 'src/a.ts', sha256Before: 'a', sha256After: 'b' }],
    });
    expect(report.summary.byTarget.generated).toBe(1);
    expect(report.summary.byGroup).toStrictEqual({ 'MG-16': 1 });
  });

  it('[report-sites] a name no generated module provides keeps the package target', () => {
    const { site } = resolveSite(DRAFT, 'applied', TABLE, []);
    expect(site.to.kind).toBe('better-effect');
    const typeOnly = resolveSite({ ...DRAFT, key: 'Logger.layer' }, 'applied', TABLE, [
      { name: 'other', module: 'src/migrated/other.ts', typeOnly: false },
    ]);
    expect(typeOnly.site.to.kind).toBe('better-effect');
  });

  it('[report-sites] a residual draft keeps the group of its row and becomes an F3 fallback', () => {
    const { site, row } = resolveSite(DRAFT, 'residual', TABLE, GENERATED);
    expect(row.group).toBe('MG-01');
    expect(site.to.module).toBe('@better-effect/core');
    expect(site.fallback).toStrictEqual({ kind: 'F3', reason: DRAFT.message });
  });

  it('[report-sites] a draft with no row is unmapped (invalid)', () => {
    const applied = resolveSite({ ...DRAFT, key: 'Nope.nothing' }, 'applied', TABLE, GENERATED);
    expect(applied.row.group).toBe(UNMAPPED_GROUP);
    expect(applied.row.outcome).toBe('inferred');
    expect(applied.row.row.id).not.toBe('');
    expect(applied.site.fallback).toBeUndefined();
    const residual = resolveSite({ ...DRAFT, key: undefined }, 'residual', TABLE, GENERATED);
    expect(residual.row.group).toBe(UNMAPPED_GROUP);
    expect(residual.row.outcome).toBe('fallback');
    expect(residual.site.key).toBe('migrate-run/direct');
    expect(residual.site.fallback?.kind).toBe('F3');
  });

  it('[report-sites] a malformed draft never throws and yields a valid unmapped site (exceptional)', () => {
    const draft: SiteDraft = {
      rule: '',
      messageID: '',
      file: 'src/a.ts',
      line: 0,
      column: 0,
      key: '',
      message: '',
    };
    const { site, row } = resolveSite(draft, 'residual', TABLE, GENERATED);
    expect(row.group).toBe(UNMAPPED_GROUP);
    expect(site.key).not.toBe('');
    expect(row.row.id).not.toBe('');
    const report = buildReport({
      ...parts(),
      sites: [site],
      mapping: { [site.key]: row },
      files: [{ file: 'src/a.ts', sha256Before: 'a', sha256After: 'b' }],
    });
    expect(validateReport(report)).toStrictEqual([]);
  });

  it('[RAT-18] a rewritten Rational site is in OS-15 and names the generated file', async () => {
    const table = await valueOfOp(loadMappingTable());
    const names = await valueOfOp(loadGeneratedNames());
    const draft: SiteDraft = {
      ...DRAFT,
      rule: 'migrate-rational',
      messageID: 'autoFraction',
      key: 'Rational.sum',
    };
    const { site, row } = resolveSite(draft, 'applied', table, names);
    expect([row.group, site.to]).toStrictEqual([
      'OS-15',
      { kind: 'generated', module: 'src/migrated/rational.ts', name: 'addFractions' },
    ]);
  });

  it('[report-sites] the lint table reaches the report with target and introduces', async () => {
    const table = await valueOfOp(loadMappingTable());
    expect(table.rows.get('Effect.runPromise')?.target).toBe('@better-effect/core');
    expect(table.rows.get('Effect.runPromise')?.introduces).toContain('run');
    expect(table.rows.get('Function.pipe')?.target).toBe('platform');
  });
});
