import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { diskReader } from '../deviations-audit-disk.ts';
import { audit, auditText, formatFinding, splitRow } from '../deviations-audit.ts';
import type { DeviationFinding, DeviationsReader } from '../deviations-audit.ts';
import {
  DIRECTORY,
  FILE,
  OTHER_FILE,
  PART1_HEADER,
  PART2_FILE,
  PART2_HEADER,
  PART3_FILE,
  REPO_ROOT,
  deviationRow,
  memoryReader,
  table,
} from './support/deviations.ts';

function brief(finding: DeviationFinding): Omit<DeviationFinding, 'message'> {
  const { file, line, row, problem } = finding;
  return { file, line, row, problem };
}

function messages(findings: readonly DeviationFinding[]): string {
  return findings.map((finding) => finding.message).join('\n');
}

const SLASH = '\\';
const PIPE_SPAN = '`a | b`';

function rowCells(...betterEffect: readonly string[]): readonly string[] {
  return [
    'DV-90',
    'Their default',
    ...betterEffect,
    'behaviour',
    'QG-02 easier to debug',
    'Test QS-06',
    'Nothing to do',
  ];
}

describe('deviations-audit', () => {
  it('[DA-01] complete rows pass, also with extra spaces and a TBD inside a sentence (valid)', () => {
    const text = table(PART1_HEADER, [
      deviationRow('DV-90'),
      deviationRow('DV-91', { enforcedBy: 'Runtime code. Test QS-06; lint rule planned (TBD)' }),
      deviationRow('DV-92', { padded: true }),
    ]);

    const report = auditText(text, FILE);

    expect(report.rows).toBe(3);
    expect(report.findings).toEqual([]);
  });

  it('[DA-02] a row without a reason fails with its file, line and id (invalid)', () => {
    const text = table(PART1_HEADER, [
      deviationRow('DV-91', { reason: '—' }),
      deviationRow('DV-96', { reason: '—', padded: true }),
    ]);

    const report = auditText(text, FILE);

    expect(report.rows).toBe(2);
    expect(report.findings.map(brief)).toEqual([
      { file: FILE, line: 3, row: 'DV-91', problem: 'missing-reason' },
      { file: FILE, line: 4, row: 'DV-96', problem: 'missing-reason' },
    ]);
    expect(report.findings.map(formatFinding)[0]).toMatch(
      /^docs\/architecture\/arc42\/effect-deviations\.md:3: DV-91 has no reason:/u,
    );
  });

  it.each(['', '-', '—', '–', '?', 'TBD', 'tbd', 'todo', 'n/a', 'N/A', '**TBD**'])(
    '[DA-03] a placeholder "Enforced by" cell counts as missing: "%s" (invalid)',
    (enforcedBy) => {
      const text = table(PART1_HEADER, [deviationRow('DV-91', { enforcedBy })]);

      const report = auditText(text, FILE);

      expect(report.findings.map(brief)).toEqual([
        { file: FILE, line: 3, row: 'DV-91', problem: 'missing-enforced-by' },
      ]);
      expect(messages(report.findings)).toContain('Enforced by');
    },
  );

  it('[DA-04] a matched row needs a reason and an enforced-by like any other row (invalid)', () => {
    const text = table(PART1_HEADER, [
      deviationRow('DV-95', { kind: 'none (matched)', reason: '—', enforcedBy: '—' }),
    ]);

    const report = auditText(text, FILE);

    expect(report.findings.map(brief)).toEqual([
      { file: FILE, line: 3, row: 'DV-95', problem: 'missing-reason' },
      { file: FILE, line: 3, row: 'DV-95', problem: 'missing-enforced-by' },
    ]);
  });

  it('[DA-05] the "Why" column of the second part is the reason column (invalid)', () => {
    const text = table(PART2_HEADER, [
      deviationRow('DV-92'),
      deviationRow('DV-93', { reason: '—' }),
    ]);

    const report = auditText(text, PART2_FILE);

    expect(report.rows).toBe(2);
    expect(report.findings.map(brief)).toEqual([
      { file: PART2_FILE, line: 4, row: 'DV-93', problem: 'missing-reason' },
    ]);
  });

  it('[DA-06] a pipe inside a code span or written as \\| stays in its cell (valid)', () => {
    const line = deviationRow('DV-90', {
      betterEffect: "`'abort' | 'join'`",
      migration: String.raw`a \| b`,
    });

    const report = auditText(table(PART1_HEADER, [line]), FILE);
    const cells = splitRow(line);

    expect(report.rows).toBe(1);
    expect(report.findings).toEqual([]);
    expect(cells).toHaveLength(7);
    expect(cells[2]).toContain("'abort' | 'join'");
    expect(cells[6]).toBe('a | b');
  });

  it('[DA-1200-1] [regression] a pipe inside a double-backtick code span stays in its cell (valid)', () => {
    const line = deviationRow('DV-90', { betterEffect: "``'abort' | 'join'``" });

    const report = auditText(table(PART1_HEADER, [line]), FILE);
    const cells = splitRow(line);

    expect(report.rows).toBe(1);
    expect(report.findings).toEqual([]);
    expect(cells).toHaveLength(7);
    expect(cells[2]).toBe("``'abort' | 'join'``");
  });

  it('[DA-1200-2] [regression] a single backtick does not close a double-backtick code span (valid)', () => {
    const span = '``a ` | b``';
    const line = deviationRow('DV-90', { betterEffect: span });

    const report = auditText(table(PART1_HEADER, [line]), FILE);
    const cells = splitRow(line);

    expect(report.rows).toBe(1);
    expect(report.findings).toEqual([]);
    expect(cells).toHaveLength(7);
    expect(cells[2]).toBe(span);
  });

  it('[DA-07] a row with more cells than its header is reported as malformed only (invalid)', () => {
    const text = table(PART1_HEADER, [
      deviationRow('DV-94', { reason: 'abort | join', enforcedBy: '—' }),
    ]);

    const report = auditText(text, FILE);

    expect(report.rows).toBe(1);
    expect(report.findings.map(brief)).toEqual([
      { file: FILE, line: 3, row: 'DV-94', problem: 'malformed-row' },
    ]);
    expect(messages(report.findings)).toMatch(/has 8 cells .* has 7\b/u);
  });

  it.each<[string, string]>([
    ['a pipe', '``a | b``'],
    ['a pipe and a single backtick', '``a ` | b``'],
  ])(
    '[DA-1256-1] [regression] a double-backtick span with %s stays in its cell (valid)',
    (_content, betterEffect) => {
      const line = deviationRow('DV-90', { betterEffect });

      const report = auditText(table(PART1_HEADER, [line]), FILE);

      expect(report.rows).toBe(1);
      expect(report.findings).toEqual([]);
      expect(splitRow(line)).toEqual(rowCells(betterEffect));
    },
  );

  it('[DA-1256-2] [regression] one unmatched backtick in plain text does not join cells (valid)', () => {
    const betterEffect = 'a ` b';
    const line = deviationRow('DV-90', { betterEffect });

    const report = auditText(table(PART1_HEADER, [line]), FILE);

    expect(report.rows).toBe(1);
    expect(report.findings).toEqual([]);
    expect(splitRow(line)).toEqual(rowCells(betterEffect));
  });

  it.each([2, 4])(
    '[DA-1256-3] [regression] a code span after %d backslashes stays in its cell (valid)',
    (count) => {
      const betterEffect = `${SLASH.repeat(count)}${PIPE_SPAN}`;
      const line = deviationRow('DV-90', { betterEffect });

      const report = auditText(table(PART1_HEADER, [line]), FILE);

      expect(report.rows).toBe(1);
      expect(report.findings).toEqual([]);
      expect(splitRow(line)).toEqual(rowCells(betterEffect));
    },
  );

  it.each([1, 3])(
    '[DA-1256-4] [regression] an opening backtick after %d backslashes is escaped, so the pipe splits (invalid)',
    (count) => {
      const slashes = SLASH.repeat(count);
      const line = deviationRow('DV-90', { betterEffect: `${slashes}${PIPE_SPAN}` });

      const report = auditText(table(PART1_HEADER, [line]), FILE);

      expect(report.rows).toBe(1);
      expect(report.findings.map(brief)).toEqual([
        { file: FILE, line: 3, row: 'DV-90', problem: 'malformed-row' },
      ]);
      expect(splitRow(line)).toEqual(rowCells(`${slashes}\`a`, 'b`'));
    },
  );

  it('[DA-08] a deviation table without an "Enforced by" column fails at its header (invalid)', () => {
    const text = [
      '| ID | Effect default | better-effect | Kind | Reason | Migration |',
      '|---|---|---|---|---|---|',
      '| DV-90 | Their default | Our default | behaviour | QG-02 | Nothing to do |',
    ].join('\n');

    const report = auditText(text, FILE);

    expect(report.rows).toBe(1);
    expect(report.findings.map(brief)).toEqual([
      { file: FILE, line: 1, row: '', problem: 'missing-column' },
    ]);
    expect(messages(report.findings)).toContain('Enforced by');
  });

  it('[DA-09] other tables and bullet lines are not deviation rows (valid)', () => {
    const text = [
      table(PART1_HEADER, [deviationRow('DV-90')]),
      '',
      '| Change | Old text | Count |',
      '|---|---|---|',
      '| A renamed runner | — | — |',
      '',
      '| Id | Note |',
      '|---|---|',
      '| QS-42 | — |',
      '',
      '- DV-99 — TBD',
    ].join('\n');

    const report = auditText(text, FILE);

    expect(report.rows).toBe(1);
    expect(report.findings).toEqual([]);
  });

  it('[DA-10] every part of the deviations table is read, and no other document (invalid)', () => {
    const reader = memoryReader({
      [FILE]: table(PART1_HEADER, [deviationRow('DV-90')]),
      [PART2_FILE]: table(PART2_HEADER, [deviationRow('DV-91', { reason: '—' })]),
      [PART3_FILE]: table(PART2_HEADER, [deviationRow('DV-92')]),
      [OTHER_FILE]: table(PART1_HEADER, [deviationRow('DV-93', { reason: '—' })]),
    });

    const report = audit(reader);

    expect(report.rows).toBe(3);
    expect(report.findings.map(brief)).toEqual([
      { file: PART2_FILE, line: 3, row: 'DV-91', problem: 'missing-reason' },
    ]);
  });

  it.each<[string, () => DeviationsReader]>([
    ['no file in the folder', () => memoryReader({})],
    [
      'deviations files without a row',
      () => memoryReader({ [FILE]: '# Deviations\n', [PART2_FILE]: '| QS-42 | — |\n' }),
    ],
    ['no folder on disk', () => diskReader(path.join(REPO_ROOT, 'no-such-folder'))],
  ])('[DA-11] an audit with nothing to check fails: %s (exceptional)', (_example, makeReader) => {
    const report = audit(makeReader());

    expect(report.rows).toBe(0);
    expect(report.findings.map(brief)).toEqual([
      { file: DIRECTORY, line: 0, row: '', problem: 'no-rows' },
    ]);
    expect(messages(report.findings)).toContain('no deviation rows found');
  });

  it('[DA-12] [regression] every row of the synced deviations tables has a reason and an enforced-by, and the planned rows are printed, not failed', () => {
    const reader = diskReader(REPO_ROOT);
    const expected = reader
      .listFiles(DIRECTORY)
      .filter((name) => /^effect-deviations(?:-part\d+)?\.md$/u.test(name))
      .flatMap((name) => reader.readFile(`${DIRECTORY}/${name}`).split('\n'))
      .filter((line) => /^\|\s*DV-\d+\s*\|/u.test(line)).length;

    const report = audit(reader);
    process.stderr.write(report.planned.map((item) => `${formatFinding(item)}\n`).join(''));

    expect(report.findings.map(formatFinding)).toEqual([]);
    expect(report.rows).toBe(expected);
    expect(report.rows).toBeGreaterThan(0);
  });
});
