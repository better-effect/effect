import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');

const PAGE = 'docs/migration/editor-tooling.md';

const UPSTREAM_ITEMS: readonly string[] = Object.freeze([
  'TS language-service plugin (editor)',
  '`patch` (puts diagnostics into tsc)',
  'CLI `diagnostics`',
  'CLI `quickfixes`',
  'CLI `codegen`',
  'CLI `overview` / `layerinfo`',
  'CLI `setup` / `config`',
  'patched TS 7 compiler (`tsc` mode)',
  'patched `tsrs`',
  'Oxlint type-aware rules',
  'vite-plus integration',
  'LSP-based linter',
  'exit-code options per severity',
  'comment directives to silence a rule',
]);

const DISPOSITIONS: readonly string[] = Object.freeze(['covered by', 'not needed', 'open']);

const CELL_BREAK = /(?<!\\)\|/u;

interface Row {
  readonly item: string;
  readonly disposition: string;
  readonly followUp: string;
}

function read(relative: string): string {
  return readFileSync(path.join(ROOT, relative), 'utf8');
}

function rowsOf(markdown: string): readonly Row[] {
  return markdown
    .split('\n')
    .filter(
      (line) => line.startsWith('| ') && !line.startsWith('| Upstream') && !line.includes('---'),
    )
    .map((line) => line.split(CELL_BREAK).map((cell) => cell.trim()))
    .map(([, item = '', disposition = '', , followUp = '']) => ({ item, disposition, followUp }));
}

function problemsOf(rows: readonly Row[]): readonly string[] {
  const missing = UPSTREAM_ITEMS.filter(
    (item) => rows.filter((row) => row.item === item).length !== 1,
  );
  const unknown = rows.filter((row) => !UPSTREAM_ITEMS.includes(row.item));
  const badKind = rows.filter((row) => !DISPOSITIONS.includes(row.disposition));
  const noIssue = rows.filter(
    (row) => row.disposition === 'open' && !/^#[1-9]\d*$/u.test(row.followUp),
  );
  return [
    ...missing.map((item) => `${item}: not exactly once`),
    ...unknown.map((row) => `${row.item}: not an upstream item`),
    ...badKind.map((row) => `${row.item}: disposition ${row.disposition}`),
    ...noIssue.map((row) => `${row.item}: open without an issue`),
  ];
}

const GOOD_ROWS: readonly Row[] = UPSTREAM_ITEMS.map((item) => ({
  item,
  disposition: 'not needed',
  followUp: '',
}));

describe('[editor-tooling] the mapping of the Effect editor tooling and the editor setup', () => {
  it('[ET-01] the repository recommends the ESLint and oxlint extensions and no others', () => {
    const parsed: unknown = JSON.parse(read('.vscode/extensions.json'));
    const recommendations: unknown =
      typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'recommendations') : [];
    expect(recommendations).toEqual(['dbaeumer.vscode-eslint', 'oxc.oxc-vscode']);
  });

  it('[ET-02] the page maps every upstream item exactly once and nothing else', () => {
    expect(problemsOf(rowsOf(read(PAGE)))).toEqual([]);
  });

  it('[ET-03] [regression] a table with a missing, doubled, unknown or unsettled row is reported', () => {
    const target = 'CLI `codegen`';
    const changed = (change: Partial<Row>): readonly Row[] =>
      GOOD_ROWS.map((row) => (row.item === target ? { ...row, ...change } : row));
    const without = GOOD_ROWS.filter((row) => row.item !== target);
    const twice = [...GOOD_ROWS, ...GOOD_ROWS.filter((row) => row.item === target)];
    const extra = [
      ...GOOD_ROWS,
      { item: 'something else', disposition: 'not needed', followUp: '' },
    ];
    expect(problemsOf(without)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(twice)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(extra)).toEqual(['something else: not an upstream item']);
    expect(problemsOf(changed({ disposition: 'later' }))).toEqual([`${target}: disposition later`]);
    expect(problemsOf(changed({ disposition: 'open' }))).toEqual([
      `${target}: open without an issue`,
    ]);
    expect(problemsOf([])).toEqual(UPSTREAM_ITEMS.map((item) => `${item}: not exactly once`));
  });

  it('[ET-04] the setup text names the TypeScript versions of the catalogue', () => {
    const catalogue = read('pnpm-workspace.yaml');
    const typed = /^ {2}typescript: (\S+)$/mu.exec(catalogue)?.[1] ?? '';
    const compiler = /^ {2}typescript-7: npm:typescript@(\S+)$/mu.exec(catalogue)?.[1] ?? '';
    expect(typed).not.toBe('');
    expect(compiler).not.toBe('');
    expect(read(PAGE)).toContain(`TypeScript ${typed}`);
    expect(read(PAGE)).toContain(`TypeScript ${compiler}`);
  });

  it('[ET-05] the commands that the page says cover a row exist in the CLI', () => {
    const page = read(PAGE);
    const check = read('packages/cli/src/check.ts');
    const main = read('packages/cli/src/main.ts');
    expect(page).toContain('`better-effect check --format=text\\|json\\|agent`');
    expect(check).toContain('--format=text|json|agent');
    expect(page).toContain('`better-effect check --fix`');
    expect(check).toContain('[--fix');
    expect(page).toContain('`better-effect report`');
    expect(main).toContain("'report'");
  });
});
