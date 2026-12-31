import { panic } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { buildReport, renderMarkdown, validateReport, writeReport } from '../src/report.ts';
import { REPORT_DIR, UNKNOWN_GROUP } from '../src/report-model.ts';
import type { MigrationReport, SiteInput } from '../src/report-model.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { realPorts } from './support/project.ts';
import { FORK, SLEEP, TIMEOUT, parts } from './support/report-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';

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
  '- src/b.ts:2:1 f1 no equivalent runtime',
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
    readText: async (path) => {
      const text = files.get(path);
      return text === undefined ? Promise.reject(missing(path)) : Promise.resolve(text);
    },
    writeText: async (path, content) => {
      if (failWrites) {
        return Promise.reject(new Error('disk full'));
      }
      files.set(path, content);
      return Promise.resolve();
    },
    exists: async (path) => Promise.resolve(files.has(path)),
    list: async () => Promise.resolve([]),
    rename: async (from, to) => {
      const text = files.get(from);
      if (text === undefined) {
        return Promise.reject(missing(from));
      }
      files.delete(from);
      files.set(to, text);
      return Promise.resolve();
    },
    remove: async (path) => {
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
    expect(sites.map((s) => s.id)).toStrictEqual(['src/a.ts:3:5', 'src/a.ts:9:1', 'src/b.ts:2:1']);
    expect(sites[1]).toMatchObject({
      group: 'MG-07',
      confidence: 'medium',
      semantics: ['SP-04'],
      decisions: ['D-05'],
      row: { id: 'packages/effect/Effect#timeoutOrElse', ref: 'C08:20' },
    });
    expect(validateReport(report)).toStrictEqual([]);
  });

  it('[report] sites are ordered by file, line and column', () => {
    const one = buildReport(parts({ sites: [SLEEP, TIMEOUT, FORK] }));
    const two = buildReport(parts({ sites: [FORK, TIMEOUT, SLEEP] }));
    expect(two).toStrictEqual(one);
  });

  it('[POL311-14] [regression] reports a generated policies file after helpers', () => {
    const markdown = renderMarkdown(
      buildReport(
        parts({
          generated: {
            airlocks: [],
            helpers: ['src/migrated/log.ts'],
            policies: 'src/policies.ts',
          },
        }),
      ),
    );
    const lines = markdown.split('\n');
    const generatedStart = lines.indexOf('## Generated');
    const generated = lines.slice(generatedStart, generatedStart + 5);
    expect(generated).toStrictEqual([
      '## Generated',
      'Airlocks: -',
      'Helpers: src/migrated/log.ts',
      'Policies: src/policies.ts',
      '',
    ]);
    const emptyLines = renderMarkdown(buildReport(parts())).split('\n');
    const emptyStart = emptyLines.indexOf('## Generated');
    const emptyGenerated = emptyLines.slice(emptyStart, emptyStart + 4);
    expect(emptyGenerated).toStrictEqual([
      '## Generated',
      'Airlocks: airlocks/http.ts',
      'Helpers: -',
      '',
    ]);
  });

  it('[POL311-33] the Markdown reads the policies path once', () => {
    const markdownOf = (read: (count: number) => string): { markdown: string; reads: number } => {
      const report = buildReport(parts());
      let reads = 0;
      const generated = {
        ...report.generated,
        get policies(): string {
          reads += 1;
          return read(reads);
        },
      };
      return { markdown: renderMarkdown({ ...report, generated }), reads };
    };
    const changing = markdownOf((count) => (count === 1 ? 'src/policies.ts' : 'other.ts'));
    const printed = changing.markdown.split('\n').filter((line) => line.startsWith('Policies:'));
    expect(printed).toStrictEqual(['Policies: src/policies.ts']);
    expect(changing.reads).toBe(1);
    const failing = markdownOf((count) =>
      count === 1 ? 'src/policies.ts' : panic(new Error('second read')),
    );
    expect(failing).toStrictEqual(changing);
    expect(() => markdownOf(() => panic(new Error('first read')))).toThrow('first read');
  });

  it('[SLN-11] a second row at the same position gets its own id', () => {
    const report = buildReport(parts({ sites: [TIMEOUT, SLEEP, { ...SLEEP }] }));
    const ids = report.files.flatMap((file) => file.sites.map((site) => site.id));
    expect(ids).toStrictEqual(['src/a.ts:3:5', 'src/a.ts:3:5#2', 'src/a.ts:9:1']);
    expect(validateReport(report)).toStrictEqual([]);
  });

  it('[SLN-12] the rows at one position are counted up, for each file on its own', () => {
    const other: SiteInput = { ...FORK, line: 3, column: 5 };
    const report = buildReport(parts({ sites: [other, SLEEP, { ...SLEEP }, { ...SLEEP }] }));
    const ids = report.files.flatMap((file) => file.sites.map((site) => site.id));
    expect(ids).toStrictEqual(['src/a.ts:3:5', 'src/a.ts:3:5#2', 'src/a.ts:3:5#3', 'src/b.ts:3:5']);
  });

  it('[SLN-13] a problem line names the one row that it is about', () => {
    const lost: SiteInput = { ...SLEEP, key: 'Effect.noSuchThing' };
    const report = buildReport(parts({ sites: [lost, { ...lost }] }));
    expect(report.problems).toStrictEqual([
      'site src/a.ts:3:5: no mapping entry for `Effect.noSuchThing`',
      'site src/a.ts:3:5#2: no mapping entry for `Effect.noSuchThing`',
    ]);
  });

  it('[report] the summary counts by outcome, confidence, target kind, group and rule', () => {
    const { summary } = buildReport(parts());
    expect(summary.files).toBe(3);
    expect(summary.filesChanged).toBe(1);
    expect(summary.sites).toBe(3);
    expect(summary.byOutcome).toStrictEqual({ exact: 1, inferred: 1, defaulted: 0, fallback: 1 });
    expect(summary.byConfidence).toStrictEqual({ high: 1, medium: 1, low: 1 });
    expect(summary.byTarget).toStrictEqual({
      native: 1,
      'better-effect': 1,
      'added-package': 0,
      'byo-package': 0,
      airlock: 1,
      generated: 0,
      deleted: 0,
    });
    expect(summary.byGroup).toStrictEqual({ 'MG-01': 1, 'MG-07': 1, 'MG-13': 1 });
    expect(summary.semantics).toStrictEqual({ 'SP-04': 1 });
    expect(summary.repairRounds).toBe(1);
  });

  it('[report][regression] a site that needed a fallback is marked and listed in its own section', () => {
    const report = buildReport(parts());
    const fork = report.files.flatMap((file) => file.sites).find((s) => s.id === 'src/b.ts:2:1');
    expect(fork?.outcome).toBe('fallback');
    expect(fork?.fallback).toStrictEqual({ kind: 'f1', reason: 'no equivalent runtime' });
    const markdown = renderMarkdown(report);
    expect(markdown).toContain('## Fallbacks\n- src/b.ts:2:1 f1 no equivalent runtime\n');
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
    expect(clean.tool).toStrictEqual({
      name: '@better-effect/cli',
      version: '0.1.0',
      mappingsHash: 'abc123',
    });
    expect(clean.exitCode).toBe(0);
    expect(clean.problems).toStrictEqual([]);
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
    const written = await valueOfOp(writeReport('/p', report, portsWith(fs)));
    expect(written).toStrictEqual({
      json: `/p/${REPORT_DIR}/report.json`,
      markdown: `/p/${REPORT_DIR}/report.md`,
    });
    expect(JSON.parse(files.get(written.json) ?? 'null')).toStrictEqual(report);
    expect(files.get(written.markdown)).toBe(renderMarkdown(report));
  });

  it('[report] writing the report applies each text filter to its own file', async () => {
    const report = buildReport(parts());
    const { fs, files } = memoryFs();
    const written = await valueOfOp(
      writeReport('/p', report, portsWith(fs), {
        json: (text) => text.replaceAll('src/a.ts', 'JSON'),
        markdown: (text) => text.replaceAll('src/a.ts', 'MD'),
      }),
    );
    const jsonText = files.get(written.json) ?? '';
    const markdownText = files.get(written.markdown) ?? '';
    expect(jsonText).toContain('JSON');
    expect(jsonText).not.toContain('src/a.ts');
    expect(markdownText).toContain('MD');
    expect(markdownText).not.toContain('src/a.ts');
  });

  it('[report] a write failure rejects with the cause', async () => {
    const report = buildReport(parts());
    const { fs } = memoryFs(true);
    await expect(writeReport('/p', report, portsWith(fs))).rejects.toThrow('disk full');
  });
});
