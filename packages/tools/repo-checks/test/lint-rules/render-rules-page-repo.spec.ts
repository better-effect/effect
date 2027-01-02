import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { runRulesPage } from '@better-effect/tools-lint-rules/render-rules-page';
import type { RulesPageRow } from '@better-effect/tools-lint-rules/render-rules-page';
import { REPOSITORY_ROOT } from '../../src/index.ts';
import { PAGE_ARGS } from './support/lint-rules-targets.ts';

const SCRIPT = path.join(REPOSITORY_ROOT, 'packages/tools/lint-rules/src/render-rules-page.ts');
const PAGE = path.join(REPOSITORY_ROOT, 'docs/rules/lint-rules.md');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const WRITE_COMMAND = 'pnpm nx run tools:rules-page';
const SPAWN_TIMEOUT_MS = 30_000;
const SECTION_START = /^## /m;
const OFF_AT_ROOT = 'Rules that warn at the repository root';
const USAGE = /usage:/i;
const ENFORCED = 'warn for the repository; enforced on touched files';
const EARLIER_WARNINGS: readonly string[] = [
  `| \`kernel-boundary\` | ${ENFORCED} |`,
  `| \`max-lines-per-function\` | ${ENFORCED}; in \`ts\` |`,
  `| \`naming-convention\` | ${ENFORCED}; in \`ts\` |`,
  `| \`suggest-extract\` | ${ENFORCED} |`,
];

const tempDirs: string[] = [];

const rowWith = (id: string, fix: string): RulesPageRow => ({
  id,
  kind: 'enforce',
  severity: 'error',
  fix: 'none',
  presets: ['recommended'],
  status: 'built',
  messages: { main: { what: `${id} is reported`, fix } },
  internal: [],
});

const sectionsOf = (text: string): readonly (readonly string[])[] =>
  text
    .split(SECTION_START)
    .slice(1)
    .map((part) => part.split('\n').filter((line) => line !== ''));

const idsOf = (text: string): readonly (string | undefined)[] =>
  sectionsOf(text).map((lines) => lines[0]);

const sectionOf = (text: string, id: string): readonly string[] =>
  sectionsOf(text).find((lines) => lines[0] === id) ?? [];

const tableLinesOf = (text: string): readonly string[] =>
  sectionOf(text, OFF_AT_ROOT).filter((line) => line.startsWith('|'));

function temporaryFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'rules-page-'));
  tempDirs.push(folder);
  return folder;
}

function fileIn(folder: string, name: string, source: string): string {
  const file = path.join(folder, name);
  writeFileSync(file, source);
  return file;
}

const catalogueOf = (rows: readonly RulesPageRow[]): string =>
  `export const CATALOGUE = ${JSON.stringify(rows)};\n`;

function runScript(
  args: readonly string[],
  cwd: string,
): { readonly status: number | null; readonly stderr: string } {
  const { status, stderr } = spawnSync(
    process.execPath,
    [SOURCE_CONDITION, SCRIPT, ...PAGE_ARGS, ...args],
    { cwd, encoding: 'utf8', timeout: SPAWN_TIMEOUT_MS },
  );
  return { status, stderr };
}

const committedPage = (): string => (existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '');

beforeEach(() => {
  rs.spyOn(console, 'log').mockImplementation(() => {});
  rs.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  rs.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('render-rules-page command', () => {
  it('[RP-3127-1] the committed page does not list no-comments as a root warning', () => {
    const rows = tableLinesOf(committedPage()).filter((line) => line.startsWith('| `no-comments`'));
    expect(rows).toStrictEqual([]);
  });

  it('[RP-06] the committed page is the page of the real catalogue', async () => {
    const run = runScript(['--check'], temporaryFolder());
    expect(run.status, run.stderr).toBe(0);
    expect(await runRulesPage([...PAGE_ARGS, '--check'])).toBe(0);
    expect(idsOf(committedPage())).toContain('core-mcwa-only');
  });

  it('[RP-19] [regression] the page lists a borrowed rule that warns at the root with its reason and its scopes', () => {
    const rows = tableLinesOf(committedPage())
      .filter((line) => line.startsWith('| `local/no-constant-copy`'))
      .map((line) => line.split('|').map((cell) => cell.trim()));
    expect(rows).toStrictEqual([
      [
        '',
        '`local/no-constant-copy`',
        'warn for the repository; enforced on touched files; in `src`, `tool-package-src`',
        '',
      ],
    ]);
  });

  it('[RP-4599-1] the written page holds the root warning of the borrowed row local/no-shared-copy', () => {
    const folder = temporaryFolder();
    const target = path.join(folder, 'page.md');
    expect(runScript(['--write', '--file', target], folder).status).toBe(0);
    const rows = tableLinesOf(readFileSync(target, 'utf8'))
      .map((line) => line.split('|').map((cell) => cell.trim()))
      .filter((cells) => cells[1] === '`local/no-shared-copy`');
    expect(rows).toStrictEqual([
      [
        '',
        '`local/no-shared-copy`',
        'warn for the repository; enforced on touched files; in `src`, `tool-package-src`, `tool-scripts`, `spec-files`',
        '',
      ],
    ]);
  });

  it('[RP-07] a page edited by hand fails the check and is left as it is', () => {
    const edited = `${committedPage()}A line added by hand.\n`;
    const folder = temporaryFolder();
    const copy = fileIn(folder, 'edited-copy.md', edited);
    const run = runScript(['--check', '--file', copy], folder);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('edited-copy.md');
    expect(run.stderr).toContain(WRITE_COMMAND);
    expect(readFileSync(copy, 'utf8')).toBe(edited);
  });

  it('[RP-08] a missing file fails the check and writing it makes the check pass', () => {
    const folder = temporaryFolder();
    const file = 'missing/folder/page.md';
    expect(runScript(['--check', '--file', file], folder).status).toBe(1);
    expect(runScript(['--write', '--file', file], folder).status).toBe(0);
    expect(readFileSync(path.join(folder, file), 'utf8')).toBe(committedPage());
    expect(runScript(['--check', '--file', file], folder).status).toBe(0);
  });

  it('[RP-09] wrong arguments exit with a usage line and write nothing', () => {
    const folder = temporaryFolder();
    const target = path.join(folder, 'page.md');
    const before = committedPage();
    const runs = [
      [],
      ['--check', '--write', '--file', target],
      ['--write', '--file'],
      ['--write', '--file', target, '--unknown'],
    ].map((args) => runScript(args, folder));
    expect(runs.map((run) => run.status)).toEqual([2, 2, 2, 2]);
    for (const run of runs) expect(run.stderr).toMatch(USAGE);
    expect(existsSync(target)).toBe(false);
    expect(committedPage()).toBe(before);
  });

  it('[RP-10] an unusable catalogue writes nothing and fails the run', async () => {
    const folder = temporaryFolder();
    const target = path.join(folder, 'page.md');
    const write = async (catalogue: string): Promise<number> =>
      runRulesPage([...PAGE_ARGS, '--catalogue', catalogue, '--write', '--file', target]);
    const noArray = fileIn(folder, 'no-array.mjs', 'export const CATALOGUE = {};\n');
    const noFix = fileIn(folder, 'no-fix.mjs', catalogueOf([rowWith('unfixed-rule', '')]));
    const usable = fileIn(folder, 'usable.mjs', catalogueOf([rowWith('usable-rule', 'fix it')]));
    expect(await write(noArray)).toBe(1);
    expect(await write(noFix)).toBe(1);
    expect(existsSync(target)).toBe(false);
    expect(await write(usable)).toBe(0);
    expect(idsOf(readFileSync(target, 'utf8'))).toEqual([OFF_AT_ROOT, 'usable-rule']);
  });

  it('[RP-4606-1] [regression] the committed page adds local/no-loop-only-expect once as a warning at the root for the spec files and keeps the earlier warnings', () => {
    const lines = tableLinesOf(committedPage()).map((line) => line.replaceAll(/ +/g, ' '));
    expect(lines).toEqual(expect.arrayContaining([...EARLIER_WARNINGS]));
    expect(lines.filter((line) => line.includes('no-loop-only-expect'))).toStrictEqual([
      `| \`local/no-loop-only-expect\` | ${ENFORCED}; in \`spec-files\` |`,
    ]);
  });

  it('[RP-4605-1] the committed page lists local/no-raw-git-env once as a warning at the root for the spec files', () => {
    const lines = tableLinesOf(committedPage()).map((line) => line.replaceAll(/ +/g, ' '));
    expect(lines.filter((line) => line.includes('no-raw-git-env'))).toStrictEqual([
      `| \`local/no-raw-git-env\` | ${ENFORCED}; in \`spec-files\` |`,
    ]);
  });

  it('[RP-20] the page has a table row for a repository rule that warns at the root, with its scopes', async () => {
    const folder = temporaryFolder();
    const target = path.join(folder, 'page.md');
    const usable = fileIn(folder, 'usable.mjs', catalogueOf([rowWith('usable-rule', 'fix it')]));
    expect(
      await runRulesPage([...PAGE_ARGS, '--catalogue', usable, '--write', '--file', target]),
    ).toBe(0);
    const tableRow = tableLinesOf(readFileSync(target, 'utf8')).find((line) =>
      line.startsWith('| `local/no-reflect-get` '),
    );
    expect(tableRow ?? '').toContain('in `tool-package-src`, `tool-scripts`');
  });

  it('[RP-21] [regression] the committed page lists local/no-pass-through-module as a root warning with its three scopes', () => {
    const tableRow = tableLinesOf(committedPage()).find((line) =>
      line.startsWith('| `local/no-pass-through-module` '),
    );
    expect(tableRow ?? '').toContain('in `src`, `tool-package-src`, `tool-scripts`');
  });

  it('[RP-43] a catalogue file that does not exist ends with 1, names the file and writes nothing', () => {
    const folder = temporaryFolder();
    const target = path.join(folder, 'page.md');
    const run = runScript(
      ['--catalogue', 'gone-catalogue.ts', '--write', '--file', target],
      folder,
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('gone-catalogue.ts');
    expect(existsSync(target)).toBe(false);
  });

  it('[RP-44] a config file that does not exist ends with 1, names the file and writes nothing', () => {
    const folder = temporaryFolder();
    const target = path.join(folder, 'page.md');
    const run = runScript(['--config', 'gone-config.ts', '--write', '--file', target], folder);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('gone-config.ts');
    expect(existsSync(target)).toBe(false);
  });
});
