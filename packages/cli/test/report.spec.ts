/*
Feature: migration report (what was rewritten into what)
  As a reviewer of an automatic migration
  I want one JSON report and a Markdown view of it
  So that every rewritten use is traceable to its mapping row, group, outcome and confidence

  Background:
    Given site records from the codemod and a mapping table keyed by `<module>.<member>`
    And file hashes, dependency changes, generated files, the check result and repair rounds from the other stages

  Scenario: every site has a row id, group and confidence
    Given three sites in two files, given out of order
    When buildReport runs
    Then each site record has a non-empty row id, a group, an outcome and a confidence taken from its mapping row
    And the site id is "<file>:<line>:<column>"
    And validateReport finds no fault

  Scenario: sites are ordered by file, line and column
    When the same sites are given in another order
    Then the report is identical

  Scenario: the summary counts by outcome, confidence, target kind, group and rule
    When buildReport runs for the three sites
    Then the summary holds files, changed files, sites, and the counts by outcome, confidence, target kind, group, semantic rule and the repair rounds

  Scenario: a site that needed a fallback is marked and listed in its own section
    Given a site with fallback F1
    When buildReport and renderMarkdown run
    Then the site outcome is fallback and keeps its fallback kind and reason
    And the Markdown has a Fallbacks section listing file, line, column, kind and reason

  Scenario: the Markdown lists the generated modules and the mapping hash (T-878)
    Given a report whose generated part names an airlock and a helper module
    When renderMarkdown runs
    Then a Generated section lists "Airlocks:" and "Helpers:" with those paths, "-" for an empty side
    And the header line carries the mapping hash

  Scenario: the Markdown rendering is stable
    When renderMarkdown runs twice for the same report
    Then both texts equal the expected text, including summary, dependencies, per-file tables, fallbacks and decisions used

  Scenario: the report carries the schema version, tool name and check result
    When buildReport runs
    Then schemaVersion is 1 and the tool is "@better-effect/cli" with the given version and mappings hash
    And the exit code is the check's exit code, 1 when the check has findings

  Scenario: a site without a mapping entry makes the report invalid
    Given a site whose key is not in the mapping
    When buildReport runs
    Then the site is recorded with group "unknown"
    And problems names the site and the exit code is 7

  Scenario: validation finds a site record that lost its row id
    Given a report whose first site has an empty row id
    When validateReport runs
    Then the fault names that site

  Scenario: writing the report puts the JSON and the Markdown below be-migration
    When writeReport runs for a project directory
    Then be-migration/report.json parses back to the report and be-migration/report.md equals renderMarkdown
    And both paths are returned

  Scenario: a write failure rejects with the cause
    Given a file system that fails on write
    When writeReport runs
    Then it rejects with that failure

  Scenario: a site takes group, outcome, confidence and target from the row of its key (T-1002)
    Given a rewritten draft whose key is `Effect.runPromise` and a table with that row (group MG-01, target @better-effect/core, introduces run)
    When resolveSite runs
    Then the site and its row carry group MG-01 and the row's outcome and confidence, never `unmapped`
    And the target kind is better-effect with module @better-effect/core
    And the site key and from.module are the key, not the rule name

  Scenario: a row with target platform becomes a native site (T-1002)
    Given a draft whose row target is platform
    When resolveSite runs
    Then the target kind is native

  Scenario: a site that introduces a generated name counts as generated (T-1002)
    Given a draft whose row introduces `consoleLogger` and a generated-name list that has it in src/migrated/log.ts
    When resolveSite runs
    Then the target kind is generated with that module and name
    And buildReport counts it under byTarget generated

  Scenario: a name that is not generated keeps the package target (T-1002)
    Given a row that introduces `run`, which no generated module provides
    When resolveSite runs
    Then the target kind is better-effect

  Scenario: a residual draft keeps the group of its row and is marked as a fallback (T-1002)
    Given a residual draft with a row
    When resolveSite runs
    Then the group and target come from the row and the site has fallback F3 with the message as reason

  Scenario: a draft with no row is unmapped (T-1002, invalid)
    Given a draft whose key is in no row, and one whose key is undefined
    When resolveSite runs
    Then the group is `unmapped`, the row id is never empty, an applied site is inferred and a residual site is a fallback

  Scenario: a malformed draft never throws (T-1002, exceptional)
    Given a draft with an empty rule, an empty message id, an empty key and position 0:0
    When resolveSite runs
    Then it returns an unmapped site with a non-empty row id and validateReport finds no fault in the report built from it

  Scenario: the lint table reaches the report with target and introduces (T-1002)
    When the table is read from @better-effect/lint
    Then the row of Effect.runPromise has target @better-effect/core and introduces run
    And the row of Function.pipe has target platform

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import {
  REPORT_DIR,
  UNKNOWN_GROUP,
  buildReport,
  renderMarkdown,
  validateReport,
  writeReport,
} from '../src/report.ts';
import { UNMAPPED_GROUP, resolveSite } from '../src/report-sites.ts';
import type { GeneratedNameRow } from '../src/report-sites.ts';
import { loadMappingTable } from '../src/mapping-table.ts';
import type { MappingTable } from '../src/mapping-table.ts';
import type { SiteDraft } from '../src/types.ts';
import type { MappingRow, MigrationReport, ReportParts, SiteInput } from '../src/report.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { realPorts } from './support/project.ts';

const MAPPING: Readonly<Record<string, MappingRow>> = {
  'Effect.sleep': {
    group: 'MG-01',
    outcome: 'exact',
    confidence: 'high',
    semantics: [],
    decisions: [],
    row: { id: 'packages/effect/Effect#sleep', ref: 'C08:10' },
  },
  'Effect.timeoutOrElse': {
    group: 'MG-07',
    outcome: 'inferred',
    confidence: 'medium',
    semantics: ['SP-04'],
    decisions: ['D-05'],
    row: { id: 'packages/effect/Effect#timeoutOrElse', ref: 'C08:20' },
  },
  'Effect.runFork': {
    group: 'MG-13',
    outcome: 'defaulted',
    confidence: 'low',
    semantics: [],
    decisions: ['D-41'],
    row: { id: 'packages/effect/Effect#runFork', ref: 'C08:30' },
  },
};

const SLEEP: SiteInput = {
  file: 'src/a.ts',
  line: 3,
  column: 5,
  from: { module: 'Effect', name: 'sleep' },
  to: { kind: 'better-effect', module: '@better-effect/core', name: 'sleep' },
  key: 'Effect.sleep',
};
const TIMEOUT: SiteInput = {
  file: 'src/a.ts',
  line: 9,
  column: 1,
  from: { module: 'Effect', name: 'timeoutOrElse' },
  to: { kind: 'airlock', module: 'airlocks/http.ts' },
  key: 'Effect.timeoutOrElse',
};
const FORK: SiteInput = {
  file: 'src/b.ts',
  line: 2,
  column: 1,
  from: { module: 'Effect', name: 'runFork' },
  to: { kind: 'native' },
  key: 'Effect.runFork',
  fallback: { kind: 'F1', reason: 'no equivalent runtime' },
};

function parts(overrides: Partial<ReportParts> = {}): ReportParts {
  return {
    tool: { version: '0.1.0', mappingsHash: 'abc123' },
    startedAt: '2026-11-30T10:00:00.000Z',
    finishedAt: '2026-11-30T10:00:05.000Z',
    mode: 'default',
    configHash: 'cfg1',
    project: { root: '/p', tsconfig: 'tsconfig.json', gitBefore: 'aaa111' },
    files: [
      { file: 'src/a.ts', sha256Before: 'a0', sha256After: 'a1' },
      { file: 'src/b.ts', sha256Before: 'b0', sha256After: 'b0' },
      { file: 'src/c.ts', sha256Before: 'c0', sha256After: 'c0' },
    ],
    sites: [FORK, TIMEOUT, SLEEP],
    mapping: MAPPING,
    dependencies: {
      added: [
        {
          name: '@better-effect/core',
          version: '1.0.0',
          licence: 'MIT',
          published: '2026-11-01',
          dev: false,
          area: 'core',
          sites: 2,
          verifiedAt: '2026-11-30T09:59:00.000Z',
          effectFree: true,
        },
      ],
      removed: [{ name: 'effect', version: '4.1.4' }],
    },
    generated: { airlocks: ['airlocks/http.ts'], helpers: [] },
    repairRounds: 1,
    check: {
      findings: [],
      warnings: [],
      clean: true,
      progress: { files: 3, filesWithEffect: 0 },
      exitCode: 0,
    },
    ...overrides,
  };
}

const EXPECTED_MARKDOWN = [
  '# be-codemod migration report',
  'Mode default · tool @better-effect/cli 0.1.0 · mappings abc123 · 2026-11-30T10:00:00.000Z · git aaa111 → (working tree)',
  '',
  '## Summary',
  'Files 3 (changed 1) · sites 3',
  'Outcome exact 1 · inferred 1 · defaulted 0 · fallback 1',
  'Confidence high 1 · medium 1 · low 1',
  'Target native 1 · better-effect 1 · added-package 0 · byo-package 0 · airlock 1 · generated 0 · deleted 0',
  'Semantic rules applied SP-04 ×1',
  'Check clean (0 findings) · repair rounds 1',
  '',
  '## Dependencies',
  'Added: @better-effect/core 1.0.0',
  'Removed: effect 4.1.4',
  '',
  '## Generated',
  'Airlocks: airlocks/http.ts',
  'Helpers: -',
  '',
  '## Files',
  '### src/a.ts (2 sites)',
  '| Line | From | To | Row | Group | Outcome | Conf | Rules |',
  '| 3 | Effect.sleep | better-effect @better-effect/core#sleep | C08:10 | MG-01 | exact | H | - |',
  '| 9 | Effect.timeoutOrElse | airlock airlocks/http.ts | C08:20 | MG-07 | inferred | M | SP-04 |',
  '',
  '### src/b.ts (1 site)',
  '| Line | From | To | Row | Group | Outcome | Conf | Rules |',
  '| 2 | Effect.runFork | native | C08:30 | MG-13 | fallback | L | - |',
  '',
  '## Fallbacks',
  '- src/b.ts:2:1 F1 no equivalent runtime',
  '',
  '## Marked idempotent, not proven',
  '-',
  '',
  '## Decisions used (recommended, not decided)',
  'D-05, D-41',
  '',
].join('\n');

/** A fake Fs that keeps written files in a map. */
function memoryFs(failWrites = false): { fs: Fs; files: Map<string, string> } {
  const files = new Map<string, string>();
  const missing = (path: string): Error => new Error(`missing: ${path}`);
  const fs: Fs = {
    readText: (path) => {
      const text = files.get(path);
      return text === undefined ? Promise.reject(missing(path)) : Promise.resolve(text);
    },
    writeText: (path, content) => {
      if (failWrites) {
        return Promise.reject(new Error('disk full'));
      }
      files.set(path, content);
      return Promise.resolve();
    },
    exists: (path) => Promise.resolve(files.has(path)),
    list: () => Promise.resolve([]),
    rename: (from, to) => {
      const text = files.get(from);
      if (text === undefined) {
        return Promise.reject(missing(from));
      }
      files.delete(from);
      files.set(to, text);
      return Promise.resolve();
    },
    remove: (path) => {
      files.delete(path);
      return Promise.resolve();
    },
  };
  return { fs, files };
}

function portsWith(fs: Fs): Ports {
  return { ...realPorts, fs };
}

describe('report', () => {
  it('[report] every site has a row id, group and confidence', () => {
    const report = buildReport(parts());
    const sites = report.files.flatMap((file) => file.sites);
    expect(sites).toHaveLength(3);
    for (const site of sites) {
      expect(site.row.id).not.toBe('');
      expect(site.group).not.toBe('');
      expect(['high', 'medium', 'low']).toContain(site.confidence);
      expect(['exact', 'inferred', 'defaulted', 'fallback']).toContain(site.outcome);
    }
    expect(sites.map((s) => s.id)).toEqual(['src/a.ts:3:5', 'src/a.ts:9:1', 'src/b.ts:2:1']);
    expect(sites[1]).toMatchObject({
      group: 'MG-07',
      confidence: 'medium',
      semantics: ['SP-04'],
      decisions: ['D-05'],
      row: { id: 'packages/effect/Effect#timeoutOrElse', ref: 'C08:20' },
    });
    expect(validateReport(report)).toEqual([]);
  });

  it('[report] sites are ordered by file, line and column', () => {
    const one = buildReport(parts({ sites: [SLEEP, TIMEOUT, FORK] }));
    const two = buildReport(parts({ sites: [FORK, TIMEOUT, SLEEP] }));
    expect(two).toEqual(one);
  });

  it('[report] the summary counts by outcome, confidence, target kind, group and rule', () => {
    const { summary } = buildReport(parts());
    expect(summary.files).toBe(3);
    expect(summary.filesChanged).toBe(1);
    expect(summary.sites).toBe(3);
    expect(summary.byOutcome).toEqual({ exact: 1, inferred: 1, defaulted: 0, fallback: 1 });
    expect(summary.byConfidence).toEqual({ high: 1, medium: 1, low: 1 });
    expect(summary.byTarget).toEqual({
      native: 1,
      'better-effect': 1,
      'added-package': 0,
      'byo-package': 0,
      airlock: 1,
      generated: 0,
      deleted: 0,
    });
    expect(summary.byGroup).toEqual({ 'MG-01': 1, 'MG-07': 1, 'MG-13': 1 });
    expect(summary.semantics).toEqual({ 'SP-04': 1 });
    expect(summary.repairRounds).toBe(1);
  });

  it('[report] a site that needed a fallback is marked and listed in its own section', () => {
    const report = buildReport(parts());
    const fork = report.files.flatMap((file) => file.sites).find((s) => s.id === 'src/b.ts:2:1');
    expect(fork?.outcome).toBe('fallback');
    expect(fork?.fallback).toEqual({ kind: 'F1', reason: 'no equivalent runtime' });
    const markdown = renderMarkdown(report);
    expect(markdown).toContain('## Fallbacks\n- src/b.ts:2:1 F1 no equivalent runtime\n');
  });

  it('[report] the Markdown lists the generated modules and the mapping hash', () => {
    const report = buildReport(
      parts({ generated: { airlocks: ['airlocks/http.ts'], helpers: ['src/migrated/log.ts'] } }),
    );
    const markdown = renderMarkdown(report);
    expect(markdown).toContain(
      '## Generated\nAirlocks: airlocks/http.ts\nHelpers: src/migrated/log.ts\n',
    );
    expect(markdown).toContain('mappings abc123');
  });

  it('[report] the Markdown rendering is stable', () => {
    const report = buildReport(parts());
    expect(renderMarkdown(report)).toBe(EXPECTED_MARKDOWN);
    expect(renderMarkdown(report)).toBe(EXPECTED_MARKDOWN);
  });

  it('[report] the report carries the schema version, tool name and check result', () => {
    const clean = buildReport(parts());
    expect(clean.schemaVersion).toBe(1);
    expect(clean.tool).toEqual({
      name: '@better-effect/cli',
      version: '0.1.0',
      mappingsHash: 'abc123',
    });
    expect(clean.exitCode).toBe(0);
    expect(clean.problems).toEqual([]);
    const dirty = buildReport(
      parts({
        check: {
          findings: [{ rule: 'CK-02', file: 'package.json', message: 'remove effect' }],
          warnings: [],
          clean: false,
          progress: { files: 3, filesWithEffect: 1 },
          exitCode: 1,
        },
      }),
    );
    expect(dirty.exitCode).toBe(1);
  });

  it('[report] a site without a mapping entry makes the report invalid', () => {
    const lost: SiteInput = { ...SLEEP, line: 20, key: 'Effect.noSuchThing' };
    const report = buildReport(parts({ sites: [SLEEP, lost] }));
    const site = report.files.flatMap((file) => file.sites).find((s) => s.id === 'src/a.ts:20:5');
    expect(site?.group).toBe(UNKNOWN_GROUP);
    expect(report.problems.join('\n')).toContain('src/a.ts:20:5');
    expect(report.exitCode).toBe(7);
  });

  it('[report] validation finds a site record that lost its row id', () => {
    const report = buildReport(parts());
    const [first, ...others] = report.files;
    const [site, ...rest] = first?.sites ?? [];
    expect(site).toBeDefined();
    const broken: MigrationReport = {
      ...report,
      files: [
        ...(first && site
          ? [{ ...first, sites: [{ ...site, row: { id: '', ref: '' } }, ...rest] }]
          : []),
        ...others,
      ],
    };
    expect(validateReport(broken).join('\n')).toContain('src/a.ts:3:5');
  });

  it('[report] writing the report puts the JSON and the Markdown below be-migration', async () => {
    const report = buildReport(parts());
    const { fs, files } = memoryFs();
    const written = await writeReport('/p', report, portsWith(fs));
    expect(written).toEqual({
      json: `/p/${REPORT_DIR}/report.json`,
      markdown: `/p/${REPORT_DIR}/report.md`,
    });
    expect(JSON.parse(files.get(written.json) ?? 'null')).toEqual(report);
    expect(files.get(written.markdown)).toBe(renderMarkdown(report));
  });

  it('[report] a write failure rejects with the cause', async () => {
    const report = buildReport(parts());
    const { fs } = memoryFs(true);
    await expect(writeReport('/p', report, portsWith(fs))).rejects.toThrow('disk full');
  });
});

const DRAFT: SiteDraft = {
  rule: 'migrate-run',
  messageId: 'direct',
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
    expect(row).toEqual(ROW_RUN);
    expect(row.group).not.toBe(UNMAPPED_GROUP);
    expect(site.key).toBe('Effect.runPromise');
    expect(site.from.module).toBe('Effect.runPromise');
    expect(site.to).toEqual({ kind: 'better-effect', module: '@better-effect/core' });
    expect(site.fallback).toBeUndefined();
    expect([site.file, site.line, site.column]).toEqual(['src/a.ts', 3, 7]);
  });

  it('[report-sites] a row with target platform becomes a native site', () => {
    const { site } = resolveSite({ ...DRAFT, key: 'Function.pipe' }, 'applied', TABLE, GENERATED);
    expect(site.to.kind).toBe('native');
  });

  it('[report-sites] a site that introduces a generated name is a generated target and is counted', () => {
    const draft: SiteDraft = { ...DRAFT, rule: 'migrate-logging', key: 'Logger.layer' };
    const { site, row } = resolveSite(draft, 'applied', TABLE, GENERATED);
    expect(site.to).toEqual({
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
    expect(report.summary.byGroup).toEqual({ 'MG-16': 1 });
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
    expect(site.fallback).toEqual({ kind: 'F3', reason: DRAFT.message });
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
      messageId: '',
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
    expect(validateReport(report)).toEqual([]);
  });

  it('[report-sites] the lint table reaches the report with target and introduces', async () => {
    const table = await loadMappingTable();
    expect(table.rows.get('Effect.runPromise')?.target).toBe('@better-effect/core');
    expect(table.rows.get('Effect.runPromise')?.introduces).toContain('run');
    expect(table.rows.get('Function.pipe')?.target).toBe('platform');
  });
});
