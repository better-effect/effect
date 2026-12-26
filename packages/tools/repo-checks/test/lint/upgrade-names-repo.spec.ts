import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { GENERATED_NAMES, KNOWN_NAMES, MAPPING } from '../../../../lint/src/mapping.ts';
import { SCAN_ROOT, parsed } from '../support/source-scan.ts';

interface NameRow {
  readonly name: string;
  readonly kind: string;
  readonly typeOnly: boolean;
  readonly place: string;
}

const SPEC_FILE = 'docs/specs/api-spec-all.md';
const RULE_START = '- **S-codemod-19**';
const ANY_RULE_START = '- **S-codemod-';
const TYPE_ONLY_SUFFIX = ' (type only)';
const SEPARATOR_CELL = /^:?-+:?$/u;
const NO_ROWS = `${SPEC_FILE} has no table rows under S-codemod-19`;

const CONTEXT_MEMBER = 'context member';
const EXPORT = 'export';
const GENERATED_HELPER = 'generated helper';
const KINDS: readonly string[] = [CONTEXT_MEMBER, EXPORT, GENERATED_HELPER];

const CONTEXT_INTERFACE = 'OpContext';
const CORE_API = 'docs/specs/api-sources/core.d.ts';
const API_FILES: ReadonlyMap<string, string> = new Map([
  ['@better-effect/core', CORE_API],
  ['@better-effect/wire', 'docs/specs/api-sources/wire.d.ts'],
]);

const UPGRADE_NAMES: readonly string[] = [
  'MigratedLogger',
  'UnknownFailure',
  'consoleLogger',
  'fail',
  'flip',
  'now',
  'run',
  'sleep',
  'use',
  'wire',
];

function ruleLines(): readonly string[] {
  const lines = readFileSync(path.join(SCAN_ROOT, SPEC_FILE), 'utf8').split('\n');
  const start = lines.findIndex((line) => line.startsWith(RULE_START));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith(ANY_RULE_START));
  return end === -1 ? rest : rest.slice(0, end);
}

function cellsOf(line: string): readonly string[] {
  const text = line.trim();
  if (!text.startsWith('|') || !text.endsWith('|')) return [];
  return text
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.replaceAll('`', '').trim());
}

function nameRows(): readonly NameRow[] {
  return ruleLines().flatMap((line) => {
    const cells = cellsOf(line);
    const [name = '', kindCell = '', place = ''] = cells;
    if (cells.length !== 3 || name === 'Name' || SEPARATOR_CELL.test(name)) return [];
    const typeOnly = kindCell.endsWith(TYPE_ONLY_SUFFIX);
    const kind = typeOnly ? kindCell.slice(0, -TYPE_ONLY_SUFFIX.length) : kindCell;
    return [{ name, kind, typeOnly, place }];
  });
}

function contextMembers(): readonly string[] {
  return parsed(CORE_API)
    .statements.filter(ts.isInterfaceDeclaration)
    .filter((statement) => statement.name.text === CONTEXT_INTERFACE)
    .flatMap((statement) =>
      statement.members.flatMap(({ name }) =>
        name !== undefined && ts.isIdentifier(name) ? [name.text] : [],
      ),
    );
}

function exportedFunctions(packageName: string): readonly string[] {
  const file = API_FILES.get(packageName);
  if (file === undefined) return [];
  return parsed(file)
    .statements.filter(ts.isFunctionDeclaration)
    .filter(
      ({ modifiers }) =>
        modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true,
    )
    .flatMap(({ name }) => (name === undefined ? [] : [name.text]));
}

describe('names that the upgrade writes', () => {
  it('[UPN-01] S-codemod-19 has one row with a known kind for each of the 10 names @D-181', () => {
    const rows = nameRows();
    expect(rows.length, NO_ROWS).toBeGreaterThan(0);
    for (const name of UPGRADE_NAMES) {
      const kinds = rows.filter((row) => row.name === name).map((row) => row.kind);
      expect(kinds, `rows of ${name}`).toHaveLength(1);
      expect(KINDS, `kind of ${name}`).toContain(kinds[0]);
    }
  });

  it('[UPN-02] the generated helper rows are the entries of GENERATED_NAMES with their modules @D-181', () => {
    const rows = nameRows();
    expect(rows.length, NO_ROWS).toBeGreaterThan(0);
    const listed = rows
      .filter((row) => row.kind === GENERATED_HELPER)
      .map((row) => `${row.name} ${row.place} typeOnly=${String(row.typeOnly)}`);
    const generated = GENERATED_NAMES.map(
      (entry) => `${entry.name} ${entry.module} typeOnly=${String(entry.typeOnly)}`,
    );
    expect(listed.toSorted()).toStrictEqual(generated.toSorted());
  });

  it('[UPN-03] each context member row is a member of OpContext, and each export row is exported by its package @D-181', () => {
    const rows = nameRows();
    expect(rows.length, NO_ROWS).toBeGreaterThan(0);

    const memberRows = rows.filter((row) => row.kind === CONTEXT_MEMBER);
    expect(memberRows.length, 'context member rows').toBeGreaterThan(0);
    const members = contextMembers();
    for (const row of memberRows) {
      expect(row.place, `place of ${row.name}`).toBe(CONTEXT_INTERFACE);
      expect(members, `members of ${CONTEXT_INTERFACE}`).toContain(row.name);
    }

    const exportRows = rows.filter((row) => row.kind === EXPORT);
    expect(exportRows.length, 'export rows').toBeGreaterThan(0);
    for (const row of exportRows) {
      expect(exportedFunctions(row.place), `exports of ${row.place}`).toContain(row.name);
      const known = KNOWN_NAMES.find((entry) => entry.name === row.name);
      expect(known?.from, `package of ${row.name} in KNOWN_NAMES`).toBe(row.place);
    }
  });

  it('[UPN-04] each name that the mapping introduces is a known name or has a row @D-181', () => {
    const rows = nameRows();
    expect(rows.length, NO_ROWS).toBeGreaterThan(0);
    const explained = new Set([...KNOWN_NAMES, ...rows].map((entry) => entry.name));
    const unexplained = MAPPING.flatMap((entry) =>
      entry.introduces
        .filter((name) => !explained.has(name))
        .map((name) => `${entry.key} introduces ${name}`),
    );
    expect(unexplained).toStrictEqual([]);
  });
});
