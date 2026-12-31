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

function refusal(guide: string, matrix: string): string {
  const result = syncCatalogueTables(guide, matrix, 'write');
  expect(result.kind).toBe('failure');
  if (result.kind !== 'failure') return '';
  const { code = '', message } = result.error;
  expect(code, message).not.toBe('');
  expect(code, message).not.toBe('STALE_TABLES');
  expect(code, message).not.toMatch(/^E[A-Z0-9]+$/u);
  return message;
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
  const lines = text.split('\n').map((line) => line.trim());
  const table = lines.slice(
    lines.findIndex((line) => line.startsWith('|')),
    lines.findLastIndex((line) => line.startsWith('|')) + 1,
  );
  expect(table.filter((line) => !line.startsWith('|') || !line.endsWith('|'))).toStrictEqual([]);
  const [header = '', divider = ''] = table;
  const columns = divider.slice(1, -1).split('|');
  expect(columns, divider).toHaveLength(cellsOf(header).length);
  expect(columns.filter((cell) => !/^\s*:?-+:?\s*$/u.test(cell))).toStrictEqual([]);
  return table.map((line) => cellsOf(line));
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

function expectedMessages(): string[][] {
  return builtRows().flatMap((row) =>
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

    const matrix = read(MATRIX);
    const listed = '`no-floating-op` (error)';
    const variant = matrix.replace(listed, () => `${listed}, \`no-swallowed-abort\``);
    expect(variant).not.toBe(matrix);
    const [, , ...aliased] = auditOf(generate(fixture(variant)));
    expect(aliased).toStrictEqual(expectedAudit(variant));
    const severity = rowOf('no-signal-swallow')?.severity ?? '';
    const current = `\`no-signal-swallow\` (${severity})`;
    expect(aliased[0]?.[2]?.split(current)).toHaveLength(2);
    expect(aliased[2]?.[2]).toContain(current);
    expect(aliased.flat().join('\n')).not.toContain('`no-swallowed-abort`');
  });

  it('[QGTB-03] every built message has one row with its id, severity, what and fix', () => {
    const expected = expectedMessages();
    expect(expected).not.toHaveLength(0);
    const table = block(read(generate()), RULES);
    const [header, , ...rows] = tableOf(table);
    expect(header).toStrictEqual(['Rule', 'Message', 'Severity', 'What', 'Fix']);
    expect(rows).toStrictEqual(expected);
    const prose = table.split('\n').map((line) => line.replaceAll(/`[^`]*`/gu, ''));
    expect(
      prose.filter((line) => line.trimStart().startsWith('|') && /(?<!\\)[<>]/u.test(line)),
    ).toStrictEqual([]);
    expect(table).toContain('&lt;https URL or #issue&gt;');
    expect(table).toContain('`// workaround: #<issue>`');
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
    const reference = read(generate());
    expect(tableOf(block(reference, AUDIT)).slice(2)).toStrictEqual(expectedAudit(read(MATRIX)));
    expect(tableOf(block(reference, RULES)).slice(2)).toStrictEqual(expectedMessages());
    const forms = ['\n', '\r\n'].flatMap((eol) => [
      { eol, ending: '' },
      { eol, ending: eol },
    ]);
    for (const { eol, ending } of forms) {
      const other = '<!-- generated:other -->\nkeep $& | <this>\n<!-- /generated:other -->';
      const initial = `${other}\n\n${template()}`.replaceAll('\n', eol) + ending;
      const file = fixture(initial);
      const stale = diagnostic(file, MATRIX, 'check', true);
      expect(stale).toContain(AUDIT);
      expect(stale).toContain(RULES);
      expect(stale).toContain(COMMAND);
      expect(read(file)).toBe(initial);
      expect(diagnostic(file, MATRIX, 'write')).toBe('');
      let expected = initial;
      for (const name of [AUDIT, RULES]) {
        const interior = block(reference, name).replaceAll('\n', eol);
        expected = expected.replace(
          markers(name).replaceAll('\n', eol),
          () => `<!-- generated:${name} -->${interior}<!-- /generated:${name} -->`,
        );
      }
      const fresh = read(file);
      expect(fresh).toBe(expected);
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
      const affected = new RegExp(name, 'u');
      return [
        contents.replace(start, `${start}suffix`),
        contents.replace(end, `${end}suffix`),
        contents.replace(start, ''),
        contents.replace(end, ''),
        contents.replace(markers(name), ''),
        `${contents}\n${markers(name)}`,
        contents.replace(markers(name), `${start}\nkept before the pair\n${markers(name)}`),
        contents.replace(markers(name), `${markers(name)}\nkept after the pair\n${end}`),
        contents.replace(markers(name), `${end}\n${start}`),
      ].map((text) => ({ affected, text }));
    });
    const either = new RegExp(`${AUDIT}|${RULES}`, 'u');
    const whole = ['', markers(AUDIT).replace('old', markers(RULES))].map((text) => ({
      affected: either,
      text,
    }));
    for (const { affected, text } of [...broken, ...whole]) {
      expect(text).not.toBe(contents);
      const file = fixture(text);
      const problem = refusal(file, MATRIX);
      expect(problem, text).toMatch(/marker/iu);
      expect(problem, text).toMatch(affected);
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
    const next = new RegExp(`line ${index + 2}\\b`, 'u');
    const header = lines.findIndex((entry) => entry.startsWith('| Guarantee | Compiler |'));
    expect(header).toBeGreaterThan(-1);
    const table = new RegExp(`line ${header + 1}\\b`, 'u');
    const cases = [
      { row: '', at: table },
      { row: `${line}\n${line}`, at: next },
      { row: line.replace('QS-06, QS-16', ''), at: here },
      { row: line.replace('`signal` on the context and in the airlock callback', ''), at: here },
      { row: line.replace(/\| `forward-signal`[^|]*\|/u, '| |'), at: here },
      { row: line.replace(/\| `forward-signal`[^|]*\|/u, '| the signal rules |'), at: here },
      { row: line.replace('forward-signal', 'unknown-rule'), at: here },
      { row: line.replace(' | ', ' / '), at: here },
      { row: `${line}\n${line.replace('QG-10.3', 'QG-10.3a')}`, at: next },
    ];
    for (const { row, at } of cases) {
      expect(row).not.toBe(line);
      const file = fixture(template());
      const source = fixture(matrix.replace(line, () => row));
      const problem = refusal(file, source);
      expect(problem, row).toContain(source);
      expect(problem, row).toMatch(at);
      expect(read(file)).toBe(template());
    }
  });

  it('[QGTB-10] an unreadable input is reported separately from stale content', () => {
    const file = fixture(template());
    const missing = `${file}.missing`;
    expect(diagnostic(file, missing, 'write', false)).toContain(missing);
    const absent = syncCatalogueTables(file, missing, 'write');
    expect(absent.kind === 'failure' ? absent.error.code : absent.kind).toBe('ENOENT');
    expect(read(file)).toBe(template());
    expect(diagnostic(missing, MATRIX, 'check', false)).toContain(missing);
    const result = syncCatalogueTables(missing, MATRIX, 'check');
    expect(result.kind === 'failure' ? result.error.code : result.kind).toBe('ENOENT');
  });
});
