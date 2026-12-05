import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { checkTestIds, formatFinding, readCatalogueRows } from '../check-test-ids.ts';
import type { CatalogueRowFacts } from '../check-test-ids.ts';
import type { TestIdMention } from '../test-id-map.ts';

const SCRIPT = path.resolve(import.meta.dirname, '../check-test-ids.ts');
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const RULES_FOLDER = path.join(REPO_ROOT, 'packages/lint/test/rules');
const SCAN_TIMEOUT_MS = 120_000;
const EXIT_FAILED = 1;
const EXIT_BAD_INPUT = 2;
const SUMMARY_LINE =
  /^check-test-ids: (\d+) rule ids named in (\d+) spec files; all (\d+) required rules covered\n$/u;
const CATALOGUE_FILE = 'packages/lint/src/catalogue.ts';
const NO_ARRAY = `${CATALOGUE_FILE} does not export an array CATALOGUE`;
const NEXT_STEP_UNKNOWN =
  'is not a lint catalogue id. Change it to the id of a row in packages/lint/src/catalogue/rows.ts, or drop the brackets; [regression] is the only other bracket tag (Q86)';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(files: Readonly<Record<string, string>> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-test-ids-'));
  tempDirs.push(dir);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(dir, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return dir;
}

function run(args: readonly string[], cwd: string = REPO_ROOT) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const row = (
  id: string,
  kind: CatalogueRowFacts['kind'] = 'enforce',
  status: CatalogueRowFacts['status'] = 'built',
): CatalogueRowFacts => ({ id, kind, status });

const title = (id: string, line: number, proves = true, file = 'x.spec.ts'): TestIdMention => ({
  id,
  file,
  line,
  kind: 'title',
  proves,
});

const harness = (id: string, line: number, proves = true, file = 'x.spec.ts'): TestIdMention => ({
  id,
  file,
  line,
  kind: 'harness',
  proves,
});

describe('check-test-ids', () => {
  it('[TI-01] rows that each have a proving title or harness mention give no finding and are counted', () => {
    const rows = [row('a'), row('b', 'migrate')];

    expect(checkTestIds(rows, [title('a', 3), harness('b', 8)])).toStrictEqual({
      findings: [],
      required: 2,
      mapSize: 2,
    });
  });

  it.each([
    ['no mention at all', []],
    ['only mentions that do not prove', [title('a', 3, false), harness('a', 9, false)]],
  ] as const)('[TI-02] a required rule with %s is a rule without test', (_what, mentions) => {
    const check = checkTestIds([row('a')], mentions);

    expect(check.findings).toStrictEqual([
      { code: 'be/rule-without-test', id: 'a', location: undefined },
    ]);
    expect(
      formatFinding(check.findings[0] ?? { code: 'be/rule-without-test', id: '', location: '' }),
    ).toBe(
      "be/rule-without-test a: no test that runs names it (DL-69). Add [a] to the title of a test that runs, or call runRuleCases('a', …) with an active host and non-empty cases",
    );
  });

  it('[TI-03] a title that names an unknown id is a finding wherever it is, a harness label that is no id is not', () => {
    const check = checkTestIds(
      [row('a')],
      [title('a', 2), title('nope', 4), title('nope', 9, false), harness('nope-label', 12)],
    );

    expect(check.findings).toStrictEqual([
      { code: 'be/unknown-rule-in-test', id: 'nope', location: 'x.spec.ts:4' },
      { code: 'be/unknown-rule-in-test', id: 'nope', location: 'x.spec.ts:9' },
    ]);
    expect(
      formatFinding(check.findings[0] ?? { code: 'be/rule-without-test', id: '', location: '' }),
    ).toBe(`x.spec.ts:4 be/unknown-rule-in-test [nope] ${NEXT_STEP_UNKNOWN}`);
  });

  it('[TI-04] ids match exactly in both directions, unknown ids first', () => {
    const check = checkTestIds(
      [row('no-throw'), row('no-throw-in-op')],
      [title('no-throw-in-op', 3), title('no-throw-in-op-extra', 7)],
    );

    expect(check.findings.map(({ code, id }) => [code, id])).toStrictEqual([
      ['be/unknown-rule-in-test', 'no-throw-in-op-extra'],
      ['be/rule-without-test', 'no-throw'],
    ]);
  });

  it('[TI-05] a backlog row and a borrowed row are never required, and a proving title may name the borrowed id', () => {
    const rows = [row('later', 'enforce', 'backlog'), row('lent', 'borrowed')];

    expect(checkTestIds(rows, [title('lent', 5)])).toStrictEqual({
      findings: [],
      required: 0,
      mapSize: 1,
    });
  });

  it('[TI-06] the reserved title tag regression gives no finding and does not count in the map', () => {
    expect(
      checkTestIds(
        [row('a')],
        [title('a', 2), title('regression', 5), title('regression', 8, false)],
      ),
    ).toStrictEqual({ findings: [], required: 1, mapSize: 1 });
  });

  it.each([
    ['undefined', undefined, NO_ARRAY],
    ['an object', {}, NO_ARRAY],
    [
      'a row without an id',
      [{ kind: 'enforce', status: 'built' }],
      `${CATALOGUE_FILE}: row 0 has no string "id"`,
    ],
    [
      'a row with another kind',
      [{ id: 'a', kind: 'other', status: 'built' }],
      `${CATALOGUE_FILE}: row 0 (a) has a "kind" outside migrate, enforce, borrowed`,
    ],
    [
      'a row with another status',
      [{ id: 'a', kind: 'enforce', status: 'done' }],
      `${CATALOGUE_FILE}: row 0 (a) has a "status" outside built, backlog`,
    ],
  ] as const)(
    '[TI-07] a loaded catalogue that is %s is rejected with one line',
    (_what, value, line) => {
      expect(readCatalogueRows(value)).toStrictEqual({ rows: [], errors: [line] });
    },
  );

  it('[TI-07] a valid two-row catalogue is read as it is', () => {
    const rows = [row('a'), row('b', 'migrate', 'backlog')];

    expect(readCatalogueRows(rows)).toStrictEqual({ rows, errors: [] });
  });

  it(
    '[TI-08] the repository passes with one summary line, whichever way the spec folder is spelled',
    () => {
      const plain = run([]);
      const absolute = run(['--specs', RULES_FOLDER]);
      const relative = run(['--specs', './packages/lint/test/rules/']);
      const [, named, files, covered] = SUMMARY_LINE.exec(plain.stdout) ?? [];

      expect(plain.stderr).toBe('');
      expect(plain.status).toBe(0);
      expect(Number(named)).toBeGreaterThan(0);
      expect(Number(files)).toBeGreaterThan(0);
      expect(Number(covered)).toBeGreaterThan(0);
      expect(Number(named)).toBeGreaterThanOrEqual(Number(covered));
      expect(absolute).toStrictEqual(plain);
      expect(relative).toStrictEqual(plain);
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[TI-09] an unknown id in a title and every rule without a test fail the run, unknown ids first',
    () => {
      const specs = tempDir({
        'a.spec.ts': "import { it } from '@rstest/core';\nit('[no-such-rule] x', () => {});",
      });

      const outcome = run(['--specs', specs]);
      const lines = outcome.stderr.split('\n').filter((line) => line !== '');
      const unknown = lines.flatMap((line, index) =>
        line.includes('be/unknown-rule-in-test') ? [index] : [],
      );
      const without = lines.flatMap((line, index) =>
        line.startsWith('be/rule-without-test ') ? [index] : [],
      );

      expect(outcome.status).toBe(EXIT_FAILED);
      expect(outcome.stdout).toBe('');
      expect(
        lines.some((line) =>
          line.includes(`a.spec.ts:2 be/unknown-rule-in-test [no-such-rule] ${NEXT_STEP_UNKNOWN}`),
        ),
      ).toBe(true);
      expect(lines.some((line) => line.startsWith('be/rule-without-test migrate-run:'))).toBe(true);
      expect(unknown.length).toBeGreaterThan(0);
      expect(Math.max(...unknown)).toBeLessThan(Math.min(...without));
    },
    SCAN_TIMEOUT_MS,
  );

  describe('[TI-10] bad input exits 2 with one named line before the catalogue is loaded', () => {
    const cases: readonly (readonly [
      string,
      (tmp: string) => readonly string[],
      (tmp: string) => string,
      Readonly<Record<string, string>>,
    ])[] = [
      [
        'a missing folder',
        (tmp) => ['--specs', `${tmp}/missing`],
        (tmp) => `check-test-ids: spec folder not found: ${tmp}/missing`,
        {},
      ],
      [
        'a regular file',
        (tmp) => ['--specs', `${tmp}/file.txt`],
        (tmp) => `check-test-ids: spec path is not a folder: ${tmp}/file.txt`,
        { 'file.txt': 'text' },
      ],
      [
        'a path below a regular file',
        (tmp) => ['--specs', `${tmp}/file.txt/child`],
        (tmp) => `check-test-ids: cannot read spec folder ${tmp}/file.txt/child: ENOTDIR`,
        { 'file.txt': 'text' },
      ],
      [
        'a folder whose only entry is a folder named like a spec',
        (tmp) => ['--specs', tmp],
        (tmp) => `check-test-ids: no *.spec.ts files under ${tmp}`,
        { 'folder.spec.ts/x.ts': 'export {};' },
      ],
      [
        'a folder with only a note',
        (tmp) => ['--specs', tmp],
        (tmp) => `check-test-ids: no *.spec.ts files under ${tmp}`,
        { 'notes.md': 'notes' },
      ],
      [
        '--specs without a folder',
        () => ['--specs'],
        () => 'check-test-ids: --specs needs a folder',
        {},
      ],
      ['an unknown flag', () => ['--fix'], () => 'check-test-ids: unknown argument: --fix', {}],
      [
        '--specs given twice',
        (tmp) => ['--specs', tmp, '--specs', tmp],
        () => 'check-test-ids: unknown argument: --specs',
        {},
      ],
    ];

    it.each(cases)('%s', (_what, args, line, files) => {
      const tmp = tempDir(files);
      const elsewhere = tempDir();

      const outcome = run(args(tmp), elsewhere);

      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toBe(`${line(tmp)}\n`);
      expect(outcome.status).toBe(EXIT_BAD_INPUT);
    });
  });
});
