import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { renderRulesPage, runRulesPage } from '../render-rules-page.ts';
import type { RulesPage, RulesPageMessage, RulesPageRow } from '../render-rules-page.ts';

interface PageInternal {
  readonly gate: string;
  readonly level: string;
  readonly files?: readonly string[];
  readonly reason?: string;
}

interface PageRow extends RulesPageRow {
  readonly internal?: readonly PageInternal[];
}
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.join(REPO_ROOT, 'tools/scripts/render-rules-page.ts');
const PAGE = path.join(REPO_ROOT, 'docs/rules/lint-rules.md');
const SPAWN_TIMEOUT_MS = 30_000;
const THIRD_PARTY = 'A configured third-party rule.';
const FRONT_MATTER = /^---\ntitle: Lint rules\n(?:.*\n)*?---\n/;
const SECTION_START = /^## /m;
const OFF_AT_ROOT = 'Rules that warn at the repository root';
const USAGE = /usage:/i;
const FENCE = /```[^\n]*\n([\s\S]*?)```/g;
const QUIET_FLAG = /--quiet/g;
const WARNING_WORD = /warning/i;
const ENFORCED = 'warn for the repository; enforced on touched files';
const EARLIER_WARNINGS: readonly string[] = [
  `| \`kernel-boundary\` | ${ENFORCED} |`,
  `| \`max-lines-per-function\` | ${ENFORCED}; in \`ts\` |`,
  `| \`naming-convention\` | ${ENFORCED}; in \`ts\` |`,
  `| \`no-comments\` | ${ENFORCED} |`,
  `| \`suggest-extract\` | ${ENFORCED} |`,
];

const tempDirs: string[] = [];

const message = (what: string, fix: string): RulesPageMessage => ({ what, fix });

function row(id: string, fields: Partial<PageRow> = {}): PageRow {
  return {
    id,
    kind: 'enforce',
    severity: 'error',
    fix: 'none',
    presets: ['recommended'],
    status: 'built',
    messages: { main: message(`${id} is reported`, `rewrite ${id}`) },
    internal: [],
    ...fields,
  };
}

const textOf = (page: RulesPage): string => (page.kind === 'page' ? page.text : '');

const introOf = (text: string): string => text.split(SECTION_START)[0] ?? '';

const fencedBlocksOf = (text: string): readonly string[] =>
  [...text.matchAll(FENCE)].map((match) => match[1] ?? '');

const withoutBlocksOf = (text: string): string => text.replaceAll(FENCE, '');

const sectionsOf = (text: string): readonly (readonly string[])[] =>
  text
    .split(SECTION_START)
    .slice(1)
    .map((part) => part.split('\n').filter((line) => line !== ''));

const idsOf = (text: string): readonly (string | undefined)[] =>
  sectionsOf(text).map((lines) => lines[0]);

const sectionOf = (text: string, id: string): readonly string[] =>
  sectionsOf(text).find((lines) => lines[0] === id) ?? [];

const factsOf = (text: string, id: string): string => sectionOf(text, id)[1] ?? '';

const tableLinesOf = (text: string): readonly string[] =>
  sectionOf(text, OFF_AT_ROOT).filter((line) => line.startsWith('|'));

function temporaryFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'rules-page-'));
  tempDirs.push(folder);
  return folder;
}

function catalogueModule(folder: string, name: string, source: string): string {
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
  const { status, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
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

describe('render-rules-page text', () => {
  it('[RP-01] a new built row gets a section with its facts and every message', () => {
    const text = textOf(
      renderRulesPage([
        row('brand-new-rule', {
          severity: 'warn',
          fix: 'fix',
          presets: ['recommended', 'strict'],
          messages: {
            first: message('the first thing is reported', 'do the first thing'),
            second: message('the second thing is reported', 'do the second thing'),
          },
        }),
        row('suggesting-rule', { fix: 'suggestion' }),
        row('unlisted-rule', { presets: [] }),
      ]),
    );
    expect(text).toMatch(FRONT_MATTER);
    expect(sectionOf(text, 'brand-new-rule')).toEqual([
      'brand-new-rule',
      'Severity: warn. Autofix: applied by `--fix`. Presets: recommended, strict.',
      '- the first thing is reported',
      '  - Fix: do the first thing',
      '- the second thing is reported',
      '  - Fix: do the second thing',
    ]);
    expect(factsOf(text, 'suggesting-rule')).toBe(
      'Severity: error. Autofix: editor suggestion. Presets: recommended.',
    );
    expect(factsOf(text, 'unlisted-rule')).toBe('Severity: error. Autofix: none. Presets: none.');
  });

  it('[RP-02] every built row has one section, borrowed rows are marked, backlog rows are absent', () => {
    const text = textOf(
      renderRulesPage([
        row('own-rule'),
        row('moving-rule', { kind: 'migrate' }),
        row('foreign-rule', { kind: 'borrowed' }),
        row('later-rule', { kind: 'enforce', status: 'backlog' }),
      ]),
    );
    expect(idsOf(text)).toEqual(['foreign-rule', 'moving-rule', 'own-rule']);
    expect(factsOf(text, 'foreign-rule')).toBe(
      `Severity: error. Autofix: none. Presets: recommended. ${THIRD_PARTY}`,
    );
    expect(factsOf(text, 'own-rule')).not.toContain(THIRD_PARTY);
    expect(factsOf(text, 'moving-rule')).not.toContain(THIRD_PARTY);
    expect(text).not.toContain('later-rule');
    expect(introOf(text)).toMatch(/\b3\b/);
    expect(introOf(text)).toMatch(/do not edit/i);
    expect(introOf(text)).toContain('--write');
  });

  it('[RP-03] sections are sorted by id in code unit order whatever the row order', () => {
    const rows = ['ab-rule', 'a-z', 'Zed', 'a-b'].map((id) => row(id));
    const first = textOf(renderRulesPage(rows));
    const second = textOf(renderRulesPage([...rows].toReversed()));
    expect(idsOf(first)).toEqual(['Zed', 'a-b', 'a-z', 'ab-rule']);
    expect(second).toBe(first);
  });

  it('[RP-04] an angle bracket is escaped outside code spans and kept inside them', () => {
    const messages = {
      main: message('a <Tag> outside and `<inside>` a span', 'keep `a<b` and drop <it>'),
    };
    const text = textOf(renderRulesPage([row('angle-rule', { messages })]));
    expect(sectionOf(text, 'angle-rule').slice(2)).toEqual([
      '- a \\<Tag> outside and `<inside>` a span',
      '  - Fix: keep `a<b` and drop \\<it>',
    ]);
  });

  it('[RP-05] a built row without a message or a usable fix gives no page', () => {
    const page = renderRulesPage([
      row('fine-rule'),
      row('silent-rule', { messages: {} }),
      row('empty-fix-rule', { messages: { main: message('reported', '') } }),
      row('blank-fix-rule', { messages: { main: message('reported', '   ') } }),
      row('later-rule', { status: 'backlog', messages: {} }),
    ]);
    expect(page.kind).toBe('incomplete');
    expect(page.kind === 'incomplete' ? [...page.ids].toSorted() : []).toEqual([
      'blank-fix-rule',
      'empty-fix-rule',
      'silent-rule',
    ]);
    expect(page).not.toHaveProperty('text');
  });

  it('[RP-11] the intro shows one run command per tool and each carries --max-warnings 0', () => {
    for (const rows of [[row('own-rule')], []]) {
      const blocks = fencedBlocksOf(introOf(textOf(renderRulesPage(rows))));
      expect(blocks).toHaveLength(1);
      const [block = ''] = blocks;
      expect(block).toMatch(/^eslint .*--max-warnings 0/m);
      expect(block).toMatch(/^oxlint .*--max-warnings 0/m);
      expect(block).toMatch(/^rslint .*--max-warnings 0/m);
    }
  });

  it('[RP-12] no example on the page uses --quiet and the intro says not to', () => {
    const text = textOf(renderRulesPage([row('own-rule')]));
    for (const block of fencedBlocksOf(text)) expect(block).not.toContain('--quiet');
    const prose = withoutBlocksOf(introOf(text));
    expect(prose.match(QUIET_FLAG)).toHaveLength(1);
    expect(prose).toMatch(WARNING_WORD);
  });

  it('[RP-17] the intro says which presets also run the rules of a base preset', () => {
    const prose = withoutBlocksOf(introOf(textOf(renderRulesPage([row('own-rule')]))));
    expect(prose).toContain(
      '`recommended-type-checked` also runs every rule of `recommended`, `strict-type-checked` also runs every rule of `strict`',
    );
    expect(prose).toContain('`adopt` runs every rule of `strict` as a warning');
  });

  it('[RP-13] each built row that warns at the root for the whole repo gets one table row with its reason, sorted by id', () => {
    const text = textOf(
      renderRulesPage([
        row('later-rule', { status: 'backlog' }),
        row('foreign-rule', { kind: 'borrowed' }),
        row('z-kept-rule', {
          internal: [
            { gate: 'root', level: 'warn', reason: 'findings on main; turns on in #3128' },
          ],
        }),
        row('a-kept-rule', {
          internal: [
            { gate: 'root', level: 'warn', reason: 'findings on main; turns on in #3127' },
          ],
        }),
        row('plain-rule'),
      ]),
    );
    expect(tableLinesOf(text)).toEqual([
      '| Rule | Reason |',
      '| --- | --- |',
      '| `a-kept-rule` | findings on main; turns on in #3127 |',
      '| `z-kept-rule` | findings on main; turns on in #3128 |',
    ]);
  });

  it('[RP-14] [regression] the warn-at-root table is absent when no built row warns at the root', () => {
    const text = textOf(
      renderRulesPage([
        row('changed-only', { internal: [{ gate: 'changed', level: 'error' }] }),
        row('plain-rule'),
      ]),
    );
    expect(sectionOf(text, OFF_AT_ROOT)).toEqual([]);
  });

  it('[RP-15] [regression] a row that warns at the root for a file list is in the table with its scopes', () => {
    const text = textOf(
      renderRulesPage([
        row('filed-off', {
          internal: [
            {
              gate: 'root',
              level: 'warn',
              files: ['packages/kernel/**'],
              reason: 'turns on in #3126',
            },
          ],
        }),
        row('whole-off', {
          internal: [
            { gate: 'root', level: 'warn', reason: 'findings on main; turns on in #3128' },
          ],
        }),
      ]),
    );
    expect(sectionOf(text, 'filed-off').length).toBeGreaterThan(0);
    expect(tableLinesOf(text)).toContain(
      '| `filed-off` | turns on in #3126; in `packages/kernel/**` |',
    );
  });

  it('[RP-16] a pipe in a reason is escaped so the table keeps its columns', () => {
    const text = textOf(
      renderRulesPage([
        row('piped-rule', {
          internal: [
            { gate: 'root', level: 'warn', reason: 'findings on main | more; turns on in #3127' },
          ],
        }),
      ]),
    );
    const table = tableLinesOf(text);
    expect(
      table.some(
        (line) => line.includes('piped-rule') && line.includes('findings on main \\| more'),
      ),
    ).toBe(true);
  });
});

describe('render-rules-page command', () => {
  it('[RP-06] the committed page is the page of the real catalogue', () => {
    const run = runScript(['--check'], temporaryFolder());
    expect(run.status).toBe(0);
    expect(idsOf(committedPage())).toContain('core-mcwa-only');
  });

  it('[RP-19] the page lists a borrowed rule that warns at the root with its reason and its scopes', () => {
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
    const copy = catalogueModule(folder, 'edited-copy.md', edited);
    const run = runScript(['--check', '--file', copy], folder);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('edited-copy.md');
    expect(run.stderr).toContain('--write');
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
    const write = ['--write', '--file', target];
    const noArray = catalogueModule(folder, 'no-array.mjs', 'export const CATALOGUE = {};\n');
    const noFix = catalogueModule(
      folder,
      'no-fix.mjs',
      catalogueOf([row('unfixed-rule', { messages: { main: message('reported', '') } })]),
    );
    const usable = catalogueModule(folder, 'usable.mjs', catalogueOf([row('usable-rule')]));
    expect(await runRulesPage(write, noArray)).toBe(1);
    expect(await runRulesPage(write, noFix)).toBe(1);
    expect(existsSync(target)).toBe(false);
    expect(await runRulesPage(write, usable)).toBe(0);
    expect(idsOf(readFileSync(target, 'utf8'))).toEqual([OFF_AT_ROOT, 'usable-rule']);
  });

  it('[RP-4606-1] [regression] the committed page adds local/no-loop-only-expect once as a warning at the root for the spec files and keeps the earlier warnings', () => {
    const lines = tableLinesOf(committedPage()).map((line) => line.replaceAll(/ +/g, ' '));
    expect(lines).toEqual(expect.arrayContaining([...EARLIER_WARNINGS]));
    expect(lines.filter((line) => line.includes('no-loop-only-expect'))).toStrictEqual([
      `| \`local/no-loop-only-expect\` | ${ENFORCED}; in \`spec-files\` |`,
    ]);
  });

  it('[RP-20] the page has a table row for a repository rule that warns at the root, with its scopes', async () => {
    const folder = temporaryFolder();
    const target = path.join(folder, 'page.md');
    const usable = catalogueModule(folder, 'usable.mjs', catalogueOf([row('usable-rule')]));
    expect(await runRulesPage(['--write', '--file', target], usable)).toBe(0);
    const tableRow = tableLinesOf(readFileSync(target, 'utf8')).find((line) =>
      line.startsWith('| `local/no-reflect-get` '),
    );
    expect(tableRow ?? '').toContain('in `tool-package-src`, `tool-scripts`');
  });

  it('[RP-21] the committed page lists local/no-pass-through-module as a root warning with its three scopes', () => {
    const tableRow = tableLinesOf(committedPage()).find((line) =>
      line.startsWith('| `local/no-pass-through-module` '),
    );
    expect(tableRow ?? '').toContain('in `src`, `tool-package-src`, `tool-scripts`');
  });
});
