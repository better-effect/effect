import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { rowOf } from '@better-effect/lint';
import { REPO_ROWS } from './lint-config/repo-scopes.ts';
import { syncCatalogueTables } from '../src/catalogue-tables.ts';
import { REPOSITORY_ROOT } from '../src/index.ts';

const MATRIX = path.join(REPOSITORY_ROOT, 'docs/architecture/arc42/G3.md');
const GUIDE = path.join(REPOSITORY_ROOT, 'docs/agent-guide/agent-guide.md');
const AUDIT = 'qg-10-audit';
const RULES = 'catalogue-rules';
const COMMAND = 'pnpm nx run tools-repo-checks:catalogue-tables';
const FIXTURE_NAME = 'test guide.md';
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { force: true, recursive: true });
});

function diagnostic(
  guide: string,
  matrix: string,
  mode: 'check' | 'write',
  stale?: boolean,
): string {
  const result = syncCatalogueTables(guide, matrix, mode);
  if (result.kind === 'ok') return '';
  expect(result.kind).toBe('failure');
  if (result.kind !== 'failure') return 'unexpected defect';
  expect(result.error.message.trim()).not.toBe('');
  if (stale !== undefined) expect(result.error.code === 'STALE_TABLES').toBe(stale);
  return result.error.message;
}

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

function fixture(text: string): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'catalogue tables '));
  folders.push(folder);
  const file = path.join(folder, FIXTURE_NAME);
  writeFileSync(file, text);
  return file;
}

function markers(name: string): string {
  return `<!-- generated:${name} -->\nold\n<!-- /generated:${name} -->`;
}

function template(): string {
  return ['Before', markers(AUDIT), 'Between', markers(RULES), 'After'].join('\n\n');
}

function generate(matrix: string = MATRIX): string {
  const file = fixture(template());
  expect(diagnostic(file, matrix, 'write')).toBe('');
  return file;
}

function block(text: string, name: string): string {
  return text.split(`<!-- generated:${name} -->`)[1]?.split('<!-- /generated:')[0] ?? '';
}

function decode(cell: string): string {
  return cell
    .replaceAll('\\|', '|')
    .split('`')
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replaceAll('\\<', '<').replaceAll('&lt;', '<').replaceAll('&gt;', '>'),
    )
    .join('`');
}

function cellsOf(line: string): string[] {
  return line
    .slice(1, -1)
    .split(/(?<!\\)\|/u)
    .map((cell) => decode(cell.slice(1).trimEnd()));
}

function tableOf(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => cellsOf(line));
}

function compare(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function builtRows() {
  const ids = new Set(REPO_ROWS.map((row) => row.id));
  return Array.from(ids, (id) => rowOf(id))
    .filter((row) => row !== undefined)
    .filter((row) => row.status === 'built')
    .toSorted((left, right) => compare(left.id, right.id));
}

function lintCell(cell: string, goal: string): string {
  const listed = new Set(Array.from(cell.matchAll(/`([^`]+)`/gu), (match) => match[1] ?? ''));
  return builtRows()
    .filter(
      (row) =>
        listed.has(row.id) ||
        listed.has(row.renamedFrom ?? '') ||
        (/\(([^()]*)\)$/u.exec(row.goal)?.[1]?.split(/,\s*/u).includes(goal) ?? false),
    )
    .map((row) => `\`${row.id}\` (${row.severity})`)
    .join(', ');
}

function expectedAudit(matrix: string): string[][] {
  const section = matrix.split('### CC-18 ')[1]?.split('### CC-19 ')[0] ?? '';
  return section
    .split('\n')
    .filter((line) => line.startsWith('| QG-10.'))
    .map((line) => cellsOf(line.trimEnd()).map((cell) => cell.trim()))
    .toSorted((left, right) => compare(left[0] ?? '', right[0] ?? ''))
    .map((cells, index) => [
      cells[0] ?? '',
      cells[1] ?? '',
      lintCell(cells[2] ?? '', `G${index + 1}`),
      cells[3] ?? '',
    ]);
}

function auditOf(file: string): string[][] {
  return tableOf(block(read(file), AUDIT));
}

function checkDrift(name: string): string {
  const file = generate();
  const original = read(file);
  const stale = original.replace(block(original, name), '\nstale\n');
  writeFileSync(file, stale);
  const problem = diagnostic(file, MATRIX, 'check', true);
  expect(problem).toContain(COMMAND);
  expect(read(file)).toBe(stale);
  expect(diagnostic(file, MATRIX, 'write')).toBe('');
  expect(read(file)).toBe(original);
  return problem;
}

describe('catalogue tables in the agent guide', () => {
  it('[QGTB-01] the committed guide matches both generated tables', () => {
    const problem = diagnostic(GUIDE, MATRIX, 'check');
    expect(problem, problem).toBe('');
  });

  it('[QGTB-02] the seven guarantees keep their compiler and test evidence and current lint ids', () => {
    const expected = expectedAudit(read(MATRIX));
    expect(expected).toHaveLength(7);
    expect(expected[0]?.[2]).toContain('`no-raw-library-call`');
    expect(expected[1]?.[2]).toContain('`no-raw-library-call`');
    expect(expected[2]?.[2]).toContain('`no-signal-swallow`');
    expect(expected[4]?.[2]).toContain('`no-promise-all-in-op`');
    const [header, , ...rows] = auditOf(generate());
    expect(header).toStrictEqual(['Guarantee', 'Compiler', 'Lint', 'Test']);
    expect(rows).toStrictEqual(expected);
  });

  it('[QGTB-03] every built message has one row with its id, severity, what and fix', () => {
    const expected = builtRows().flatMap((row) =>
      Object.entries(row.messages)
        .toSorted(([left], [right]) => compare(left, right))
        .map(([key, message]) => [
          `\`${row.id}\``,
          `\`${key}\``,
          row.severity,
          message.what,
          message.fix,
        ]),
    );
    expect(expected).not.toHaveLength(0);
    const table = block(read(generate()), RULES);
    const [header, , ...rows] = tableOf(table);
    expect(header).toStrictEqual(['Rule', 'Message', 'Severity', 'What', 'Fix']);
    expect(rows).toStrictEqual(expected);
    const prose = table.split('\n').map((line) => line.replaceAll(/`[^`]*`/gu, ''));
    expect(prose.filter((line) => line.startsWith('|') && /(?<!\\)</u.test(line))).toStrictEqual(
      [],
    );
  });

  it('[QGTB-04] a stale audit names only the audit and check leaves it intact', () => {
    const problem = checkDrift(AUDIT);
    expect(problem).toContain(AUDIT);
    expect(problem).not.toContain(RULES);
  });

  it('[QGTB-05] a stale message table names only that table and check leaves it intact', () => {
    const problem = checkDrift(RULES);
    expect(problem).toContain(RULES);
    expect(problem).not.toContain(AUDIT);
  });

  it('[QGTB-06] CRLF, unrelated prose and the final newline state survive repeated writes', () => {
    const other = '<!-- generated:other -->\r\nkeep $& | <this>\r\n<!-- /generated:other -->';
    for (const ending of ['', '\r\n']) {
      const body = template().replaceAll('\n', '\r\n');
      const file = fixture(`${other}\r\n\r\n${body}${ending}`);
      const stale = diagnostic(file, MATRIX, 'check', true);
      expect(stale).toContain(AUDIT);
      expect(stale).toContain(RULES);
      expect(stale).toContain(COMMAND);
      expect(diagnostic(file, MATRIX, 'write')).toBe('');
      const fresh = read(file);
      const outside = fresh
        .replace(block(fresh, AUDIT), '\r\nold\r\n')
        .replace(block(fresh, RULES), '\r\nold\r\n');
      expect(outside).toBe(`${other}\r\n\r\n${body}${ending}`);
      expect(fresh.replaceAll('\r\n', '')).not.toContain('\n');
      expect(diagnostic(file, MATRIX, 'check')).toBe('');
      expect(diagnostic(file, MATRIX, 'write')).toBe('');
      expect(read(file)).toBe(fresh);
      expect(readdirSync(path.dirname(file))).toStrictEqual([FIXTURE_NAME]);
    }
  });

  it('[QGTB-07] malformed markers refuse the entire write', () => {
    const contents = template();
    const broken = [AUDIT, RULES].flatMap((name) => {
      const start = `<!-- generated:${name} -->`;
      const end = `<!-- /generated:${name} -->`;
      return [
        { name, text: contents.replace(start, `${start}suffix`) },
        { name, text: contents.replace(end, '') },
        { name, text: `${contents}\n${markers(name)}` },
        { name, text: contents.replace(markers(name), `${end}\n${start}`) },
      ];
    });
    const unnamed = [
      { name: '', text: '' },
      { name: '', text: markers(AUDIT).replace('old', markers(RULES)) },
    ];
    for (const { name, text } of [...broken, ...unnamed]) {
      const file = fixture(text);
      const problem = diagnostic(file, MATRIX, 'write', false);
      expect(problem, text).toMatch(/marker/iu);
      expect(problem, text).toContain(name);
      expect(problem, text).toContain(file);
      expect(read(file)).toBe(text);
    }
  });

  it('[QGTB-08] changed compiler and test cells flow through from CC-18 alone, in guarantee order', () => {
    const original = read(MATRIX);
    const [first = '', second = ''] = ['| QG-10.1 ', '| QG-10.2 '].map((start) =>
      original.split('\n').find((line) => line.startsWith(start)),
    );
    expect(first).not.toBe('');
    expect(second).not.toBe('');
    const changed = original
      .replace(`${first}\n${second}`, () => `${second}\n${first}`)
      .replaceAll('QS-06, QS-16', () => 'new $& test')
      .replaceAll('declared `errors`, checked at `use` and `fail`', () => 'new compiler')
      .replace('### CC-18 ', () => '| QG-10.8 | outside | `no-empty` | outside |\n\n### CC-18 ');
    const [, , ...rows] = auditOf(generate(fixture(changed)));
    expect(rows).toStrictEqual(expectedAudit(changed));
    expect(rows[0]?.[1]).toBe('new compiler');
    expect(rows[2]?.[3]).toBe('new $& test');
  });

  it('[QGTB-09] missing evidence and unresolved ids identify the faulty source without writing', () => {
    const matrix = read(MATRIX);
    const lines = matrix.split('\n');
    const index = lines.findIndex((entry) => entry.startsWith('| QG-10.3 '));
    const line = lines[index] ?? '';
    expect(line).not.toBe('');
    const here = new RegExp(`line ${index + 1}\\b`, 'u');
    const anywhere = /line \d+/u;
    const cases = [
      { row: '', at: anywhere },
      { row: `${line}\n${line}`, at: anywhere },
      { row: line.replace('QS-06, QS-16', ''), at: here },
      { row: line.replace('`signal` on the context and in the airlock callback', ''), at: here },
      { row: line.replace(/\| `forward-signal`[^|]*\|/u, '| |'), at: here },
      { row: line.replace('forward-signal', 'unknown-rule'), at: here },
      { row: line.replace(' | ', ' / '), at: here },
      {
        row: `${line}\n${line.replace('QG-10.3', 'QG-10.3a')}`,
        at: new RegExp(`line ${index + 2}\\b`, 'u'),
      },
    ];
    for (const { row, at } of cases) {
      expect(row).not.toBe(line);
      const file = fixture(template());
      const source = fixture(matrix.replace(line, () => row));
      const problem = diagnostic(file, source, 'write', false);
      expect(problem, row).toContain(source);
      expect(problem, row).toMatch(at);
      expect(read(file)).toBe(template());
    }
  });

  it('[QGTB-10] an unreadable input is reported separately from stale content', () => {
    const file = fixture(template());
    const missing = `${file}.missing`;
    expect(diagnostic(file, missing, 'write', false)).toContain(missing);
    expect(read(file)).toBe(template());
    expect(diagnostic(missing, MATRIX, 'check', false)).toContain(missing);
    const result = syncCatalogueTables(missing, MATRIX, 'check');
    expect(result.kind === 'failure' ? result.error.code : result.kind).toBe('ENOENT');
  });
});
