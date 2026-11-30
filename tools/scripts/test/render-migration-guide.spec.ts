/*
Feature: The migration guide is generated from the data, never hand-edited
  The mapping table, the catalogue and the deviation rows are the single source. The guide
  (docs/migration/effect-to-better-effect.md, generated blocks between
  `<!-- generated:<name> -->` and `<!-- /generated:<name> -->` markers) and the agent text
  (llms.txt, section "Migrating from Effect") are rendered from them, so the same text is not
  maintained in three places. A drift check fails when a generated line was edited by hand.

  Scenario: [RMG-01] naming table has one row per mapping entry, sorted by module then member
    Given mapping entries given in a shuffled order
    When the guide is rendered
    Then the "naming" block is a table with a header, a separator and exactly one row per entry
    And the rows are ordered by module, then by member, and the first cell is the key in a code span

  Scenario: [RMG-02] naming row carries target, outcome, confidence, group and deviations
    Given an entry with deviations DV-05 and DV-06 and an entry with none
    When the guide is rendered
    Then the row cells after the key are target, outcome, confidence, group, deviations in that order
    And the deviations cell lists both ids for the first entry and no DV id for the second

  Scenario: [RMG-03] rule table text equals the catalogue what and fix
    Given a built rule with a one-sentence what and fix, a severity and presets
    When the guide is rendered
    Then the "rules" block has a row for the rule with its id, what, fix, severity and presets
    And rules that are still backlog have no row

  Scenario: [RMG-04] cell text is escaped so a pipe never breaks the table
    Given a rule whose what contains a "|" character
    When the guide is rendered
    Then the row still has the same number of cells and the pipe is escaped

  Scenario: [RMG-05] deviations block lists only the deviations the migration touches
    Given three deviations of which two are referenced by mapping entries
    When the guide is rendered
    Then the "deviations" block has one row per referenced deviation with id, Effect default, our default and what the migration writes
    And the unreferenced deviation is absent

  Scenario: [RMG-06] a mapping entry that references an unknown deviation is an error
    Given an entry that references DV-99 which has no deviation row
    When the guide is rendered
    Then rendering fails with an error that names DV-99

  Scenario: [RMG-07] empty data still renders every block
    Given no mapping entries, no rules and no deviations
    When the guide is rendered
    Then every generated block exists, the tables have only a header and a separator, and nothing throws

  Scenario: [RMG-08] output is deterministic
    Given the same data in two different input orders
    When the guide is rendered twice
    Then the blocks and the llms text are identical

  Scenario: [RMG-09] retired names appear only in the retired note
    When the guide is rendered
    Then "runOrThrow" and "fromPromise" appear in the "retired" block
    And they appear in no other block and not in the llms text

  Scenario: [RMG-10] llms section lists the commands
    When the guide is rendered
    Then the llms text mentions "better-effect upgrade" and "better-effect check"

  Scenario: [RMG-11] llms section lists the exit codes 0 to 7
    When the guide is rendered
    Then the llms text has a line for each exit code from 0 to 7

  Scenario: [RMG-12] llms section lists the migrate-from-effect rules
    Given built and backlog rules, inside and outside the migrate-from-effect preset
    When the guide is rendered
    Then the llms text names every built rule of that preset and no other rule

  Scenario: [RMG-13] files rendered from the data have no drift
    Given a guide and llms file made from a fresh render
    When the drift check runs
    Then it reports nothing

  Scenario: [RMG-14] a hand-edited guide line is drift
    Given a rule row in the guide whose fix text was edited
    When the drift check runs
    Then it reports a drift finding for the block "rules" in the markdown file

  Scenario: [RMG-15] a hand-edited llms line is drift
    Given an llms file with one changed line
    When the drift check runs
    Then it reports a drift finding for the llms file

  Scenario: [RMG-16] every referenced anchor exists as a heading
    Given a guide whose headings include every anchor used by the entries and by "rule-<id>"
    When the drift check runs
    Then no missing-anchor finding is reported

  Scenario: [RMG-17] an anchor without a heading is reported
    Given a guide without the heading for the anchor "retry"
    When the drift check runs
    Then it reports a missing-anchor finding that names "retry"

  Scenario: [RMG-18] heading slugs follow the GitHub algorithm
    Given a heading "Retry on value (R-1)" and an entry with the anchor "retry-on-value-r-1"
    When the drift check runs
    Then the anchor resolves

  Scenario: [RMG-19] a missing generated marker is an error naming the block
    Given a guide without the markers of the block "deviations"
    When the drift check runs
    Then it fails with an error that names "deviations"

  Scenario: [RMG-20] the rendered blocks are exactly the generated block names
    When the guide is rendered
    Then the keys of the blocks equal GENERATED_BLOCKS

  Scenario: [RMG-21] a hand-written rule section whose fix is not a catalogue fix is reported
    Given a "### rule-migrate-pipe" section whose "Fix:" sentence says something the catalogue no longer says
    When the drift check runs
    Then it reports a stale-fix finding for the block "rule-migrate-pipe" that names the rule

  Scenario: [RMG-22] a rule section fix that equals a catalogue fix is not reported
    Given a "### rule-migrate-pipe" section whose "Fix:" sentence is the catalogue fix with a capital first letter and a final period
    When the drift check runs
    Then no stale-fix finding is reported

  Scenario: [RMG-23] a rule section without a fix sentence is reported
    Given a "### rule-migrate-pipe" section that has no "Fix:" sentence
    When the drift check runs
    Then it reports a stale-fix finding for the block "rule-migrate-pipe"

  Scenario: [RMG-24] a section for a rule the catalogue does not have is not checked
    Given a "### rule-not-in-catalogue" section with any fix text
    When the drift check runs
    Then no stale-fix finding is reported

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import {
  GENERATED_BLOCKS,
  RETIRED_NAMES,
  checkDrift,
  renderGuide,
} from '../render-migration-guide.ts';
import type {
  GuideCatalogueRow,
  GuideDeviation,
  GuideInput,
  GuideMappingEntry,
} from '../render-migration-guide.ts';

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

/** Table rows (after header and separator) of one block. */
function rows(block: string | undefined): string[] {
  const lines = (block ?? '').split('\n').filter((line) => line.trim().startsWith('|'));
  return lines.slice(2);
}

/** Cells of a table row, honouring escaped pipes. */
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
  const out = renderGuide(input);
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
    const { markdownBlocks } = renderGuide(INPUT);
    const naming = rows(markdownBlocks['naming']);
    expect(naming).toHaveLength(ENTRIES.length);
    expect(naming.map((row) => cells(row)[0])).toEqual([
      '`Duration.seconds`',
      '`Effect.map`',
      '`Effect.mapError`',
      '`Effect.retry`',
    ]);
  });

  it('[RMG-02] naming row carries target, outcome, confidence, group and deviations', () => {
    const naming = rows(renderGuide(INPUT).markdownBlocks['naming']);
    const withDv = naming.map(cells).find((row) => row[0] === '`Effect.mapError`');
    const without = naming.map(cells).find((row) => row[0] === '`Effect.map`');
    expect(withDv?.slice(1, 5)).toEqual(['@better-effect/core', 'exact', 'high', 'MG-01']);
    expect(withDv?.[5]).toContain('DV-05');
    expect(withDv?.[5]).toContain('DV-06');
    expect(without?.[5]).not.toContain('DV-');
  });

  it('[RMG-03] rule table text equals the catalogue what and fix; backlog rules have no row', () => {
    const rules = rows(renderGuide(INPUT).markdownBlocks['rules']).map(cells);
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
    const block = renderGuide(input).markdownBlocks['rules'];
    const [row] = rows(block);
    const header = (block ?? '').split('\n').filter((line) => line.trim().startsWith('|'))[0] ?? '';
    expect(row).toContain('a \\| b');
    expect(cells(row ?? '')).toHaveLength(cells(header).length);
  });

  it('[RMG-05] deviations block lists only the deviations the migration touches', () => {
    const block = renderGuide(INPUT).markdownBlocks['deviations'];
    const dev = rows(block).map(cells);
    expect(dev.map((row) => row[0])).toEqual(['DV-05', 'DV-06']);
    expect(dev[0]).toEqual(['DV-05', DV05.effectDefault, DV05.ourDefault, DV05.migration]);
    expect(block).not.toContain('DV-07');
  });

  it('[RMG-06] a mapping entry that references an unknown deviation is an error', () => {
    const input: GuideInput = {
      ...INPUT,
      mapping: [entry({ module: 'Effect', member: 'x', deviations: ['DV-99'] })],
    };
    expect(() => renderGuide(input)).toThrow(/DV-99/);
  });

  it('[RMG-07] empty data still renders every block', () => {
    const out = renderGuide({ mapping: [], catalogue: [], deviations: [] });
    expect(Object.keys(out.markdownBlocks).sort()).toEqual([...GENERATED_BLOCKS].sort());
    for (const name of ['naming', 'rules', 'deviations']) {
      expect(rows(out.markdownBlocks[name])).toHaveLength(0);
    }
  });

  it('[RMG-08] output is deterministic', () => {
    const reversed: GuideInput = {
      mapping: [...ENTRIES].reverse(),
      catalogue: [...RULES].reverse(),
      deviations: [DV07, DV06, DV05],
    };
    const first = renderGuide(INPUT);
    expect(renderGuide(INPUT)).toEqual(first);
    expect(renderGuide(reversed)).toEqual(first);
  });

  it('[RMG-09] retired names appear only in the retired note', () => {
    const out = renderGuide(INPUT);
    for (const name of RETIRED_NAMES) {
      expect(out.markdownBlocks['retired']).toContain(name);
      for (const [block, body] of Object.entries(out.markdownBlocks)) {
        if (block !== 'retired') expect(body).not.toContain(name);
      }
      expect(out.llms).not.toContain(name);
    }
  });

  it('[RMG-10] llms section lists the commands', () => {
    const { llms } = renderGuide(INPUT);
    expect(llms).toContain('better-effect upgrade');
    expect(llms).toContain('better-effect check');
  });

  it('[RMG-11] llms section lists the exit codes 0 to 7', () => {
    const { llms } = renderGuide(INPUT);
    for (const code of [0, 1, 2, 3, 4, 5, 6, 7]) {
      expect(llms).toMatch(new RegExp(`^\\W*${String(code)}\\b`, 'm'));
    }
  });

  it('[RMG-12] llms section lists the migrate-from-effect rules', () => {
    const { llms } = renderGuide(INPUT);
    expect(llms).toContain('migrate-imports');
    expect(llms).toContain('migrate-pipe');
    expect(llms).not.toContain('migrate-later');
    expect(llms).not.toContain('no-floating-op');
  });

  it('[RMG-13] files rendered from the data have no drift', () => {
    expect(checkDrift(freshFiles().files)).toEqual([]);
  });

  it('[RMG-14] a hand-edited guide line is drift', () => {
    const { files } = freshFiles();
    const edited = {
      ...files,
      markdown: files.markdown.replace('fix of migrate-pipe', 'fix edited by hand'),
    };
    const findings = checkDrift(edited);
    expect(
      findings.some((f) => f.kind === 'drift' && f.file === 'markdown' && f.block === 'rules'),
    ).toBe(true);
  });

  it('[RMG-15] a hand-edited llms line is drift', () => {
    const { files } = freshFiles();
    const findings = checkDrift({
      ...files,
      llms: files.llms.replace('better-effect check', 'better-effect chek'),
    });
    expect(findings.some((f) => f.kind === 'drift' && f.file === 'llms')).toBe(true);
  });

  it('[RMG-16] every referenced anchor exists as a heading', () => {
    const findings = checkDrift(freshFiles().files);
    expect(findings.filter((f) => f.kind === 'missing-anchor')).toEqual([]);
  });

  it('[RMG-17] an anchor without a heading is reported', () => {
    const { files } = freshFiles(INPUT, headings(ALL_ANCHORS.filter((a) => a !== 'retry')));
    const missing = checkDrift(files).filter((f) => f.kind === 'missing-anchor');
    expect(missing).toHaveLength(1);
    expect(missing[0]?.message).toContain('retry');
  });

  it('[RMG-18] heading slugs follow the GitHub algorithm', () => {
    const input: GuideInput = {
      mapping: [entry({ module: 'Effect', member: 'retryOn', anchor: 'retry-on-value-r-1' })],
      catalogue: [],
      deviations: [],
    };
    const { files } = freshFiles(input, '## Retry on value (R-1)\n');
    expect(checkDrift(files).filter((f) => f.kind === 'missing-anchor')).toEqual([]);
  });

  it('[RMG-19] a missing generated marker is an error naming the block', () => {
    const out = renderGuide(INPUT);
    const markdown = `${headings(ALL_ANCHORS)}\n${markers(out.markdownBlocks, ['naming', 'rules', 'retired'])}\n`;
    expect(() => checkDrift({ markdown, llms: out.llms, input: INPUT })).toThrow(/deviations/);
  });

  it('[RMG-20] the rendered blocks are exactly the generated block names', () => {
    expect(Object.keys(renderGuide(INPUT).markdownBlocks)).toEqual([...GENERATED_BLOCKS]);
  });

  it('[RMG-21] a hand-written rule section whose fix is not a catalogue fix is reported', () => {
    const section =
      "### rule-migrate-pipe\n\nPipes are flat (G1). Severity: error. Fix: compare `e._tag === 'Name'`.\n";
    const { files } = freshFiles(INPUT, `${headings(ALL_ANCHORS)}\n${section}`);
    const stale = checkDrift(files).filter((f) => f.block === 'rule-migrate-pipe');
    expect(stale).toHaveLength(1);
    expect(stale[0]?.kind).toBe('stale-fix');
    expect(stale[0]?.file).toBe('markdown');
    expect(stale[0]?.message).toContain('migrate-pipe');
  });

  it('[RMG-22] a rule section fix that equals a catalogue fix is not reported', () => {
    const section =
      '### rule-migrate-pipe\n\nPipes are flat (G1). Severity: error. Fix: Fix of migrate-pipe.\n';
    const { files } = freshFiles(INPUT, `${headings(ALL_ANCHORS)}\n${section}`);
    expect(checkDrift(files)).toEqual([]);
  });

  it('[RMG-23] a rule section without a fix sentence is reported', () => {
    const section = '### rule-migrate-pipe\n\nPipes are flat (G1). Severity: error.\n';
    const { files } = freshFiles(INPUT, `${headings(ALL_ANCHORS)}\n${section}`);
    const stale = checkDrift(files).filter((f) => f.block === 'rule-migrate-pipe');
    expect(stale).toHaveLength(1);
    expect(stale[0]?.kind).toBe('stale-fix');
  });

  it('[RMG-24] a section for a rule the catalogue does not have is not checked', () => {
    const section =
      '### rule-not-in-catalogue\n\nSomething (G1). Severity: error. Fix: anything.\n';
    const { files } = freshFiles(INPUT, `${headings(ALL_ANCHORS)}\n${section}`);
    expect(checkDrift(files)).toEqual([]);
  });
});
