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

  it('[report] writing the report with a text filter applies it to the JSON and the Markdown', async () => {
    const report = buildReport(parts());
    const { fs, files } = memoryFs();
    const filter = (text: string): string => text.replaceAll('src/a.ts', 'SRC/A');
    const written = await writeReport('/p', report, portsWith(fs), filter);
    const jsonText = files.get(written.json) ?? '';
    expect(jsonText).toBe(filter(`${JSON.stringify(report, null, 2)}\n`));
    expect(jsonText).toContain('SRC/A');
    expect(jsonText).not.toContain('src/a.ts');
    expect(files.get(written.markdown)).toBe(filter(renderMarkdown(report)));
    expect(files.get(written.markdown)).not.toContain('src/a.ts');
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
