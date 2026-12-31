import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  GENERATED_BLOCKS,
  GUIDE_FILE,
  RETIRED_NAMES,
  checkDrift,
  renderGuide,
  runCli,
  writeBlocks,
} from '../render-migration-guide.ts';
import type {
  GuideCatalogueRow,
  GuideDeviation,
  GuideInput,
  GuideMappingEntry,
} from '../render-migration-guide.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { readOrEmpty } from './support/migration-guide.ts';

function entry(
  over: Partial<GuideMappingEntry> & Pick<GuideMappingEntry, 'module' | 'member'>,
): GuideMappingEntry {
  return {
    key: `${over.module}.${over.member}`,
    target: '@better-effect/core',
    outcome: 'exact',
    confidence: 'high',
    group: 'MG-01',
    anchor: 'imports',
    deviations: [],
    ...over,
  };
}

function rule(over: Partial<GuideCatalogueRow> & Pick<GuideCatalogueRow, 'id'>): GuideCatalogueRow {
  return {
    kind: 'migrate',
    severity: 'error',
    presets: ['migrate-from-effect'],
    status: 'built',
    messages: { default: { what: `what of ${over.id}`, fix: `fix of ${over.id}` } },
    ...over,
  };
}

const DV05: GuideDeviation = {
  id: 'DV-05',
  effectDefault: 'children are interrupted first',
  ourDefault: 'same default, stated explicitly',
  migration: 'writes onExit explicitly',
};
const DV06: GuideDeviation = {
  id: 'DV-06',
  effectDefault: 'interruption at any step',
  ourDefault: 'cooperative signal',
  migration: 'adds a signal check',
};
const DV07: GuideDeviation = {
  id: 'DV-07',
  effectDefault: 'automatic yielding',
  ourDefault: 'explicit yieldNow',
  migration: 'inserts yieldNow',
};

const ENTRIES: readonly GuideMappingEntry[] = [
  entry({
    module: 'Effect',
    member: 'mapError',
    deviations: ['DV-05', 'DV-06'],
    anchor: 'error-handling',
  }),
  entry({
    module: 'Duration',
    member: 'seconds',
    anchor: 'time',
    outcome: 'inferred',
    confidence: 'medium',
  }),
  entry({ module: 'Effect', member: 'map', anchor: 'combinators' }),
  entry({ module: 'Effect', member: 'retry', anchor: 'retry', group: 'MG-02' }),
];

const RULES: readonly GuideCatalogueRow[] = [
  rule({ id: 'migrate-imports', presets: ['migrate-from-effect', 'recommended'] }),
  rule({ id: 'migrate-pipe' }),
  rule({ id: 'migrate-later', status: 'backlog' }),
  rule({ id: 'no-floating-op', kind: 'enforce', presets: ['recommended'] }),
];

const INPUT: GuideInput = { mapping: ENTRIES, catalogue: RULES, deviations: [DV05, DV06, DV07] };

function rows(block: string | undefined): string[] {
  const lines = (block ?? '').split('\n').filter((line) => line.trim().startsWith('|'));
  return lines.slice(2);
}

function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

function markers(blocks: Record<string, string>, only?: readonly string[]): string {
  return Object.entries(blocks)
    .filter(([name]) => only === undefined || only.includes(name))
    .map(([name, body]) => `<!-- generated:${name} -->\n${body}\n<!-- /generated:${name} -->`)
    .join('\n\n');
}

function headings(anchors: readonly string[]): string {
  return anchors.map((anchor) => `## ${anchor.replaceAll('-', ' ')}\n`).join('\n');
}

const ALL_ANCHORS = [
  'error-handling',
  'time',
  'combinators',
  'retry',
  'rule-migrate-imports',
  'rule-migrate-pipe',
];

function freshFiles(input: GuideInput = INPUT, extraMarkdown = headings(ALL_ANCHORS)) {
  const out = assertOk(renderGuide(input));
  return {
    out,
    files: {
      markdown: `${extraMarkdown}\n${markers(out.markdownBlocks)}\n`,
      llms: out.llms,
      input,
    },
  };
}

describe('render-migration-guide', () => {
  it('[RMG-01] naming table has one row per mapping entry, sorted by module then member', () => {
    const { markdownBlocks } = assertOk(renderGuide(INPUT));
    const naming = rows(markdownBlocks['naming']);
    expect(naming).toHaveLength(ENTRIES.length);
    expect(naming.map((row) => cells(row)[0])).toStrictEqual([
      '`Duration.seconds`',
      '`Effect.map`',
      '`Effect.mapError`',
      '`Effect.retry`',
    ]);
  });

  it('[RMG-02] naming row carries target, outcome, confidence, group and deviations', () => {
    const naming = rows(assertOk(renderGuide(INPUT)).markdownBlocks['naming']);
    const withDv = naming.map(cells).find((row) => row[0] === '`Effect.mapError`');
    const without = naming.map(cells).find((row) => row[0] === '`Effect.map`');
    expect(withDv?.slice(1, 5)).toStrictEqual(['@better-effect/core', 'exact', 'high', 'MG-01']);
    expect(withDv?.[5]).toContain('DV-05');
    expect(withDv?.[5]).toContain('DV-06');
    expect(without?.[5]).not.toContain('DV-');
  });

  it('[RMG-03] rule table text equals the catalogue what and fix; backlog rules have no row', () => {
    const rules = rows(assertOk(renderGuide(INPUT)).markdownBlocks['rules']).map(cells);
    const pipe = rules.find((row) => row.includes('`migrate-pipe`') || row[0] === 'migrate-pipe');
    expect(pipe).toBeDefined();
    const text = (pipe ?? []).join(' | ');
    expect(text).toContain('what of migrate-pipe');
    expect(text).toContain('fix of migrate-pipe');
    expect(text).toContain('error');
    expect(text).toContain('migrate-from-effect');
    expect(rules.some((row) => row.join(' ').includes('migrate-later'))).toBe(false);
  });

  it('[RMG-04] cell text is escaped so a pipe never breaks the table', () => {
    const input: GuideInput = {
      ...INPUT,
      catalogue: [rule({ id: 'piped', messages: { default: { what: 'a | b', fix: 'use c' } } })],
    };
    const block = assertOk(renderGuide(input)).markdownBlocks['rules'];
    const [row] = rows(block);
    const header = (block ?? '').split('\n').find((line) => line.trim().startsWith('|')) ?? '';
    expect(row).toContain('a \\| b');
    expect(cells(row ?? '')).toHaveLength(cells(header).length);
  });

  it('[RMG-05] deviations block lists only the deviations the migration touches', () => {
    const block = assertOk(renderGuide(INPUT)).markdownBlocks['deviations'];
    const dev = rows(block).map(cells);
    expect(dev.map((row) => row[0])).toStrictEqual(['DV-05', 'DV-06']);
    expect(dev[0]).toStrictEqual(['DV-05', DV05.effectDefault, DV05.ourDefault, DV05.migration]);
    expect(block).not.toContain('DV-07');
  });

  it('[RMG-29] a deviation that shows the placeholder op name is rendered with a descriptive one', () => {
    const named: GuideDeviation = { ...DV05, ourDefault: "(`op<Spec>('name')`)" };
    const input: GuideInput = { ...INPUT, deviations: [named, DV06] };
    const block = assertOk(renderGuide(input)).markdownBlocks['deviations'];
    expect(block).toContain("(`op<Spec>('loadUser')`)");
    expect(block).not.toContain("('name')");
  });

  it('[RMG-06] a mapping entry that references an unknown deviation is an error', () => {
    const input: GuideInput = {
      ...INPUT,
      mapping: [entry({ module: 'Effect', member: 'x', deviations: ['DV-99'] })],
    };
    expect(messageOf(renderGuide(input))).toMatch(/DV-99/);
  });

  it('[RMG-07] empty data still renders every block', () => {
    const out = assertOk(renderGuide({ mapping: [], catalogue: [], deviations: [] }));
    expect(Object.keys(out.markdownBlocks).toSorted()).toStrictEqual(
      [...GENERATED_BLOCKS].toSorted(),
    );
    for (const name of ['naming', 'rules', 'deviations']) {
      expect(rows(out.markdownBlocks[name])).toHaveLength(0);
    }
  });

  it('[RMG-08] output is deterministic', () => {
    const reversed: GuideInput = {
      mapping: [...ENTRIES].toReversed(),
      catalogue: [...RULES].toReversed(),
      deviations: [DV07, DV06, DV05],
    };
    const first = assertOk(renderGuide(INPUT));
    expect(assertOk(renderGuide(INPUT))).toStrictEqual(first);
    expect(assertOk(renderGuide(reversed))).toStrictEqual(first);
  });

  it('[RMG-09] retired names appear only in the retired note', () => {
    const out = assertOk(renderGuide(INPUT));
    for (const name of RETIRED_NAMES) {
      expect(out.markdownBlocks['retired']).toContain(name);
      for (const [block, body] of Object.entries(out.markdownBlocks)) {
        if (block !== 'retired') expect(body).not.toContain(name);
      }
      expect(out.llms).not.toContain(name);
    }
  });

  it('[RMG-10] llms section lists the commands', () => {
    const { llms } = assertOk(renderGuide(INPUT));
    expect(llms).toContain('better-effect upgrade');
    expect(llms).toContain('better-effect check');
  });

  it('[RMG-11] llms section lists the exit codes 0 to 7 except 5', () => {
    const { llms } = assertOk(renderGuide(INPUT));
    for (const code of [0, 1, 2, 3, 4, 6, 7]) {
      expect(llms).toMatch(new RegExp(`^\\W*${String(code)}\\b`, 'm'));
    }
    expect(llms).not.toMatch(/^\W*5\b/mu);
  });

  it('[RMG-12] llms section lists the migrate-from-effect rules', () => {
    const { llms } = assertOk(renderGuide(INPUT));
    expect(llms).toContain('migrate-imports');
    expect(llms).toContain('migrate-pipe');
    expect(llms).not.toContain('migrate-later');
    expect(llms).not.toContain('no-floating-op');
  });

  it('[RMG-13] files rendered from the data have no drift', () => {
    expect(assertOk(checkDrift(freshFiles().files))).toStrictEqual([]);
  });

  it('[RMG-14] a hand-edited guide line is drift', () => {
    const { files } = freshFiles();
    const edited = {
      ...files,
      markdown: files.markdown.replace('fix of migrate-pipe', 'fix edited by hand'),
    };
    const findings = assertOk(checkDrift(edited));
    expect(
      findings.some((f) => f.kind === 'drift' && f.file === 'markdown' && f.block === 'rules'),
    ).toBe(true);
  });

  it('[RMG-15] a hand-edited llms line is drift', () => {
    const { files } = freshFiles();
    const findings = assertOk(
      checkDrift({
        ...files,
        llms: files.llms.replace('better-effect check', 'better-effect chek'),
      }),
    );
    expect(findings.some((f) => f.kind === 'drift' && f.file === 'llms')).toBe(true);
  });

  it('[RMG-16] every referenced anchor exists as a heading', () => {
    const findings = assertOk(checkDrift(freshFiles().files));
    expect(findings.filter((f) => f.kind === 'missing-anchor')).toStrictEqual([]);
  });

  it('[RMG-17] an anchor without a heading is reported', () => {
    const { files } = freshFiles(INPUT, headings(ALL_ANCHORS.filter((a) => a !== 'retry')));
    const missing = assertOk(checkDrift(files)).filter((f) => f.kind === 'missing-anchor');
    expect(missing).toHaveLength(1);
    expect(missing[0]?.message).toBe('no heading in the guide has the anchor "retry"');
  });

  it('[RMG-18] heading slugs follow the GitHub algorithm', () => {
    const input: GuideInput = {
      mapping: [entry({ module: 'Effect', member: 'retryOn', anchor: 'retry-on-value-r-1' })],
      catalogue: [],
      deviations: [],
    };
    const { files } = freshFiles(input, '## Retry on value (R-1)\n');
    expect(assertOk(checkDrift(files)).filter((f) => f.kind === 'missing-anchor')).toStrictEqual(
      [],
    );
  });

  it('[RMG-19] a missing generated marker is an error naming the block', () => {
    const out = assertOk(renderGuide(INPUT));
    const markdown = `${headings(ALL_ANCHORS)}\n${markers(out.markdownBlocks, ['naming', 'rules', 'retired'])}\n`;
    expect(messageOf(checkDrift({ markdown, llms: out.llms, input: INPUT }))).toMatch(/deviations/);
  });

  it('[RMG-20] the rendered blocks are exactly the generated block names', () => {
    expect(Object.keys(assertOk(renderGuide(INPUT)).markdownBlocks)).toStrictEqual([
      ...GENERATED_BLOCKS,
    ]);
  });

  it('[RMG-21] a hand-written rule section whose fix is not a catalogue fix is reported', () => {
    const section =
      "### rule-migrate-pipe\n\nPipes are flat (G1). Severity: error. Fix: compare `e._tag === 'Name'`.\n";
    const { files } = freshFiles(INPUT, `${headings(ALL_ANCHORS)}\n${section}`);
    const stale = assertOk(checkDrift(files)).filter((f) => f.block === 'rule-migrate-pipe');
    expect(stale).toHaveLength(1);
    expect(stale[0]?.kind).toBe('stale-fix');
    expect(stale[0]?.file).toBe('markdown');
    expect(stale[0]?.message).toBe(
      'section "rule-migrate-pipe" has a fix text that is not a catalogue fix of migrate-pipe; copy one from packages/lint/src/catalogue/rows.ts',
    );
  });

  it('[RMG-22] a rule section fix that equals a catalogue fix is not reported', () => {
    const section =
      '### rule-migrate-pipe\n\nPipes are flat (G1). Severity: error. Fix: Fix of migrate-pipe.\n';
    const { files } = freshFiles(INPUT, `${headings(ALL_ANCHORS)}\n${section}`);
    expect(assertOk(checkDrift(files))).toStrictEqual([]);
  });

  it('[RMG-23] a rule section without a fix sentence is reported', () => {
    const section = '### rule-migrate-pipe\n\nPipes are flat (G1). Severity: error.\n';
    const { files } = freshFiles(INPUT, `${headings(ALL_ANCHORS)}\n${section}`);
    const stale = assertOk(checkDrift(files)).filter((f) => f.block === 'rule-migrate-pipe');
    expect(stale).toHaveLength(1);
    expect(stale[0]?.kind).toBe('stale-fix');
  });

  it('[RMG-24] a section for a rule the catalogue does not have is not checked', () => {
    const section =
      '### rule-not-in-catalogue\n\nSomething (G1). Severity: error. Fix: anything.\n';
    const { files } = freshFiles(INPUT, `${headings(ALL_ANCHORS)}\n${section}`);
    expect(assertOk(checkDrift(files))).toStrictEqual([]);
  });

  it('[RMG-25] writeBlocks replaces each generated block and keeps the text around them', () => {
    const old = Object.fromEntries(GENERATED_BLOCKS.map((name) => [name, `old ${name}`]));
    const fresh = assertOk(renderGuide(INPUT)).markdownBlocks;
    const written = assertOk(writeBlocks(`intro\n\n${markers(old)}\n\noutro\n`, fresh));
    expect(written).toBe(`intro\n\n${markers(fresh)}\n\noutro\n`);
  });

  it('[RMG-26] writeBlocks on a guide without a marker pair is a named failure that names the block', () => {
    const blocks = assertOk(renderGuide(INPUT)).markdownBlocks;
    const markdown = `${markers(blocks, ['naming', 'rules', 'retired'])}\n`;
    const failed = writeBlocks(markdown, blocks);
    expect(failed.kind === 'failure' ? failed.error.name : failed.kind).toBe('MigrationGuideError');
    expect(messageOf(failed)).toBe('guide is missing the generated block markers for "deviations"');
  });
});

const PART_1 = 'docs/architecture/arc42/effect-deviations.md';
const PART_2 = 'docs/architecture/arc42/effect-deviations-part2.md';

function deviationTable(id: string): string {
  return [
    '| ID | Effect default | better-effect default | What the migration writes |',
    '|---|---|---|---|',
    `| ${id} | their ${id} | our ${id} | migration of ${id} |`,
    '',
  ].join('\n');
}

async function runInRoot(
  flag: '--check' | '--write',
  files: Readonly<Record<string, string>>,
): Promise<{ readonly code: number; readonly guide: string }> {
  const root = mkdtempSync(path.join(tmpdir(), 'migration-guide-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  const previous = process.cwd();
  process.chdir(root);
  try {
    const code = await runCli([flag]);
    return { code, guide: readOrEmpty(path.join(root, GUIDE_FILE)) };
  } finally {
    process.chdir(previous);
    rmSync(root, { recursive: true, force: true });
  }
}

function guideFiles(
  deviation: string,
  tables: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const row = entry({ module: 'Checks', member: 'canThrow', deviations: [deviation] });
  const blocks = Object.fromEntries(GENERATED_BLOCKS.map((name) => [name, '']));
  return {
    'packages/lint/src/mapping.ts': `export const MAPPING = ${JSON.stringify([row])};\n`,
    'packages/lint/src/catalogue.ts': 'export const CATALOGUE = [];\n',
    [GUIDE_FILE]: `${markers(blocks)}\n`,
    ...tables,
  };
}

describe('runCli', () => {
  const capture = useConsoleCapture();

  it('[RMG-27] [regression] an unknown argument is exit code 2 with the usage line', async () => {
    expect(await runCli(['--bogus'])).toBe(2);
    expect(capture.errors).toStrictEqual(['usage: render-migration-guide.ts (--check | --write)']);
    expect(capture.logs).toStrictEqual([]);
  });

  it('[RMG-28] [regression] a missing guide file is exit code 1 with the marker message', async () => {
    const { code } = await runInRoot('--check', {
      'packages/lint/src/mapping.ts': 'export const MAPPING = [];\n',
      'packages/lint/src/catalogue.ts': 'export const CATALOGUE = [];\n',
      [PART_1]: '',
      [PART_2]: '',
    });
    expect(code).toBe(1);
    expect(capture.errors).toStrictEqual([
      'docs/migration/effect-to-better-effect.md does not exist: the generated block markers are missing',
    ]);
  });

  it('[RMG-1235-1] a mapping row may name a deviation that only part 2 holds', async () => {
    const tables = { [PART_1]: deviationTable('DV-05'), [PART_2]: deviationTable('DV-47') };
    const { code, guide } = await runInRoot('--write', guideFiles('DV-47', tables));
    expect(capture.errors).toStrictEqual([]);
    expect(code).toBe(0);
    const block = guide
      .split('<!-- generated:deviations -->\n')[1]
      ?.split('\n<!-- /generated:deviations -->')[0];
    expect(block).toBe(
      [
        '| Deviation | Effect default | better-effect default | What the migration writes |',
        '|---|---|---|---|',
        '| DV-47 | their DV-47 | our DV-47 | migration of DV-47 |',
      ].join('\n'),
    );
  });

  it('[RMG-1235-2] [regression] an id that neither part holds is still an unknown deviation', async () => {
    const tables = { [PART_1]: deviationTable('DV-05'), [PART_2]: deviationTable('DV-47') };
    const { code } = await runInRoot('--write', guideFiles('DV-99', tables));
    expect(code).toBe(1);
    expect(capture.errors).toStrictEqual([
      'mapping entry Checks.canThrow references unknown deviation DV-99',
    ]);
  });

  it('[RMG-1235-3] an id that both parts hold is refused with the id and both files', async () => {
    const tables = { [PART_1]: deviationTable('DV-05'), [PART_2]: deviationTable('DV-05') };
    const { code } = await runInRoot('--write', guideFiles('DV-05', tables));
    expect(code).toBe(1);
    expect(capture.errors).toStrictEqual([
      `deviation DV-05 is in ${PART_1} and in ${PART_2}: keep one row`,
    ]);
  });

  it('[RMG-1235-4] a missing part 2 is refused by its name, not read as an empty table', async () => {
    const tables = { [PART_1]: deviationTable('DV-05') };
    const { code } = await runInRoot('--write', guideFiles('DV-05', tables));
    expect(code).toBe(1);
    expect(capture.errors).toStrictEqual([expect.stringContaining('effect-deviations-part2.md')]);
  });
});
