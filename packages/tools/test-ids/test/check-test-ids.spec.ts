import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { checkTestIds, formatFinding, readCatalogueRows } from '../src/check-test-ids.ts';
import type { CatalogueRowFacts } from '../src/check-test-ids.ts';
import { caseIdOf, duplicateTestIds, formatDuplicate, testCasesOf } from '../src/test-id-map.ts';
import type { TestCase, TestIdMention } from '../src/test-id-map.ts';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';

const SCRIPT = path.resolve(import.meta.dirname, '../src/main.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const SPECS_FOLDER = 'packages/lint/test/rules';
const RULES_FOLDER = path.join(REPO_ROOT, SPECS_FOLDER);
const SCAN_TIMEOUT_MS = 120_000;
const EXIT_FAILED = 1;
const EXIT_BAD_INPUT = 2;
const SUMMARY_LINE =
  /^check-test-ids: (\d+) rule ids named in (\d+) spec files; all (\d+) required rules covered\n$/u;
const CATALOGUE_FILE = 'packages/lint/src/catalogue.ts';
const ROWS_FILE = 'packages/lint/src/catalogue/rows.ts';
const LOCATIONS: readonly string[] = [
  '--catalogue',
  CATALOGUE_FILE,
  '--rows',
  ROWS_FILE,
  '--harness',
  'packages/lint/test/harness.ts',
];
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
  const result = spawnSync(process.execPath, [SOURCE_CONDITION, SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function runSpecs(args: readonly string[], cwd: string = REPO_ROOT) {
  return run([...LOCATIONS, ...args], cwd);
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

    expect(checkTestIds(rows, [title('a', 3), harness('b', 8)])).toEqual({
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

    expect(check.findings).toEqual([
      { code: 'be/rule-without-test', id: 'a', location: undefined },
    ]);
    expect(
      formatFinding(
        check.findings[0] ?? { code: 'be/rule-without-test', id: '', location: '' },
        ROWS_FILE,
      ),
    ).toBe(
      "be/rule-without-test a: no test that runs names it (DL-69). Add [a] to the title of a test that runs, or call runRuleCases('a', …) with an active host and non-empty cases",
    );
  });

  it('[TI-03] a title that names an unknown id is a finding wherever it is, a harness label that is no id is not', () => {
    const check = checkTestIds(
      [row('a')],
      [title('a', 2), title('nope', 4), title('nope', 9, false), harness('nope-label', 12)],
    );

    expect(check.findings).toEqual([
      { code: 'be/unknown-rule-in-test', id: 'nope', location: 'x.spec.ts:4' },
      { code: 'be/unknown-rule-in-test', id: 'nope', location: 'x.spec.ts:9' },
    ]);
    expect(
      formatFinding(
        check.findings[0] ?? { code: 'be/rule-without-test', id: '', location: '' },
        ROWS_FILE,
      ),
    ).toBe(`x.spec.ts:4 be/unknown-rule-in-test [nope] ${NEXT_STEP_UNKNOWN}`);
  });

  it('[TI-04] ids match exactly in both directions, unknown ids first', () => {
    const check = checkTestIds(
      [row('no-throw'), row('no-throw-in-op')],
      [title('no-throw-in-op', 3), title('no-throw-in-op-extra', 7)],
    );

    expect(check.findings.map(({ code, id }) => [code, id])).toEqual([
      ['be/unknown-rule-in-test', 'no-throw-in-op-extra'],
      ['be/rule-without-test', 'no-throw'],
    ]);
  });

  it('[TI-05] a backlog row and a borrowed row are never required, and a proving title may name the borrowed id', () => {
    const rows = [row('later', 'enforce', 'backlog'), row('lent', 'borrowed')];

    expect(checkTestIds(rows, [title('lent', 5)])).toEqual({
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
    ).toEqual({ findings: [], required: 1, mapSize: 1 });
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
      expect(readCatalogueRows(value, CATALOGUE_FILE)).toEqual({ rows: [], errors: [line] });
    },
  );

  it('[TI-07] a valid two-row catalogue is read as it is', () => {
    const rows = [row('a'), row('b', 'migrate', 'backlog')];

    expect(readCatalogueRows(rows, CATALOGUE_FILE)).toEqual({ rows, errors: [] });
  });

  it(
    '[TI-08] the repository passes with one summary line, whichever way the spec folder is spelled',
    () => {
      const plain = runSpecs(['--specs', SPECS_FOLDER]);
      const absolute = runSpecs(['--specs', RULES_FOLDER]);
      const relative = runSpecs(['--specs', './packages/lint/test/rules/']);
      const [, named, files, covered] = SUMMARY_LINE.exec(plain.stdout) ?? [];

      expect(plain.stderr).toBe('');
      expect(plain.status).toBe(0);
      expect(Number(named)).toBeGreaterThan(0);
      expect(Number(files)).toBeGreaterThan(0);
      expect(Number(covered)).toBeGreaterThan(0);
      expect(Number(named)).toBeGreaterThanOrEqual(Number(covered));
      expect(absolute).toEqual(plain);
      expect(relative).toEqual(plain);
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[TI-09] an unknown id in a title and every rule without a test fail the run, unknown ids first',
    () => {
      const specs = tempDir({
        'a.spec.ts': "import { it } from '@rstest/core';\nit('[no-such-rule] x', () => {});",
      });

      const outcome = runSpecs(['--specs', specs]);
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

      const outcome = runSpecs(args(tmp), elsewhere);

      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toBe(`${line(tmp)}\n`);
      expect(outcome.status).toBe(EXIT_BAD_INPUT);
    });
  });

  it('[TI-4084-1] a run without the spec folder, or with no argument at all, exits 2 and names the missing argument', () => {
    expect(runSpecs([])).toStrictEqual({
      status: EXIT_BAD_INPUT,
      stdout: '',
      stderr: 'check-test-ids: missing argument: --specs\n',
    });
    expect(run([])).toStrictEqual({
      status: EXIT_BAD_INPUT,
      stdout: '',
      stderr: 'check-test-ids: --catalogue needs a file\n',
    });
  });

  it.each([
    ['--catalogue', 0],
    ['--rows', 2],
    ['--harness', 4],
  ] as const)('[TI-4084-2] a run without a value for %s exits 2 and names it', (flag, at) => {
    const specs = ['--specs', SPECS_FOLDER];
    const others = LOCATIONS.toSpliced(at, 2);
    const absent = [...others, ...specs];
    const beforeAnotherFlag = [...others, flag, ...specs];
    const atTheEnd = [...others, ...specs, flag];
    const empty = [...others, flag, '', ...specs];
    for (const args of [absent, beforeAnotherFlag, atTheEnd, empty]) {
      expect(run(args)).toStrictEqual({
        status: EXIT_BAD_INPUT,
        stdout: '',
        stderr: `check-test-ids: ${flag} needs a file\n`,
      });
    }
  });

  it('[TI-4084-3] a catalogue path with no file exits 1 and prints the error', () => {
    const missing = 'packages/lint/src/no-such-catalogue.ts';
    const outcome = run([...LOCATIONS.toSpliced(1, 1, missing), '--specs', SPECS_FOLDER]);

    expect(outcome.stderr).toContain(missing);
    expect(outcome.stdout).toBe('');
    expect(outcome.status).toBe(EXIT_FAILED);
  });

  it.each([
    ['--catalogue given twice', ['--specs', 'x', '--catalogue', 'y'], '--catalogue'],
    ['--rows given twice', ['--specs', 'x', '--rows', 'y'], '--rows'],
    ['--harness given twice', ['--specs', 'x', '--harness', 'y'], '--harness'],
    ['--changed after a location', ['--changed'], '--changed'],
  ] as const)('[TI-4084-4] %s exits 2 and names the argument', (_what, args, named) => {
    expect(runSpecs(args)).toStrictEqual({
      status: EXIT_BAD_INPUT,
      stdout: '',
      stderr: `check-test-ids: unknown argument: ${named}\n`,
    });
  });

  describe('two cases with one test id', () => {
    const SPEC_A = 'packages/a/test/a.spec.ts';
    const SPEC_B = 'packages/b/test/b.spec.ts';
    const caseLine = (id: string, text: string): string => `it('[${id}] ${text}', () => {});\n`;
    const caseOf = (id: string, text: string, file: string): TestCase => ({
      id,
      title: `[${id}] ${text}`,
      file,
      line: 1,
    });

    function branchedFrom(files: Readonly<Record<string, string>>): string {
      const root = tempDir();
      const environment = isolatedGitEnvironment(root);
      fixtureGit(root, ['init', '--quiet'], environment);
      commitAll(root, files, environment);
      fixtureGit(root, ['switch', '--quiet', '--create', 'work'], environment);
      return root;
    }

    function mainAdds(root: string, files: Readonly<Record<string, string>>): void {
      const environment = isolatedGitEnvironment(root);
      fixtureGit(root, ['switch', '--quiet', 'main'], environment);
      commitAll(root, files, environment);
      fixtureGit(root, ['switch', '--quiet', 'work'], environment);
    }

    const changed = (root: string) => run(['--changed', '--base', 'main'], root);

    it('[TI-11] the id of a case is its first bracket tag that is an id, and a decision only when there is no other', () => {
      expect(caseIdOf('[KG-01] reads')).toBe('KG-01');
      expect(caseIdOf('[KG-01][regression] reads')).toBe('KG-01');
      expect(caseIdOf('[DL-456][FF-26] reads')).toBe('FF-26');
      expect(caseIdOf('[DL-456] reads')).toBe('DL-456');
      expect(caseIdOf('[B-core-conc-012] ends')).toBe('B-core-conc-012');
      expect(caseIdOf('[migrate-gen] reports')).toBeUndefined();
      expect(caseIdOf('reads [KG-01]')).toBeUndefined();
    });

    it('[TI-12] each registration form is one case, and suites and computed ids are none', () => {
      const text = [
        "it('[A-1] plain', () => {});",
        "it.each([1, 2])('[A-2] row %s', () => {});",
        "it.skipIf(true)('[A-3] skipped', () => {});",
        'it(`[A-4] text ${1}`, () => {});',
        'it(`[${id}] computed`, () => {});',
        "describe('[A-5] suite', () => {});",
        "other('[A-6] helper');",
        'it();',
      ].join('\n');
      expect(testCasesOf(text, SPEC_A).map(({ id, line }) => [id, line])).toStrictEqual([
        ['A-1', 1],
        ['A-2', 2],
        ['A-3', 3],
        ['A-4', 4],
      ]);
      expect(testCasesOf('', SPEC_A)).toStrictEqual([]);
    });

    it('[TI-13] a moved case, a new title and an old pair of cases are no finding, and one more case is one', () => {
      const first = caseOf('A-1', 'one', SPEC_A);
      const second = caseOf('A-1', 'two', SPEC_B);
      const moved = caseOf('A-1', 'one', SPEC_B);
      const renamed = caseOf('A-1', 'other text', SPEC_A);
      expect(duplicateTestIds({ before: [first], after: [moved], others: [second] })).toStrictEqual(
        [],
      );
      expect(
        duplicateTestIds({ before: [first], after: [renamed], others: [second] }),
      ).toStrictEqual([]);
      expect(duplicateTestIds({ before: [], after: [first], others: [] })).toStrictEqual([]);
      expect(
        duplicateTestIds({ before: [first], after: [first, second], others: [] }),
      ).toStrictEqual([{ added: second, other: first }]);
    });

    it('[TI-14] the message names both places and the next step, for a prefix id and for a ledger id', () => {
      const line = (id: string) =>
        formatDuplicate({ added: caseOf(id, 'one', SPEC_A), other: caseOf(id, 'two', SPEC_B) });
      expect(line('KG-01')).toBe(
        `${SPEC_A}:1 be/duplicate-test-id [KG-01] also names the case at ${SPEC_B}:1. Give this case [KG-<issue>-<n>] with the number of your issue, or take a prefix that no spec uses`,
      );
      expect(line('B-core-01')).toBe(
        `${SPEC_A}:1 be/duplicate-test-id [B-core-01] also names the case at ${SPEC_B}:1. One case keeps the id. Give this case a prefix id of its own and name the row in its title`,
      );
    });

    it('[TI-15] an id that another spec holds fails, in a committed file and in an untracked one', () => {
      const root = branchedFrom({ [SPEC_A]: caseLine('KG-01', 'old') });
      writeTree(root, { [SPEC_B]: caseLine('KG-01', 'new') });
      const untracked = changed(root);
      expect(untracked.stderr).toContain(`${SPEC_B}:1 be/duplicate-test-id [KG-01]`);
      expect(untracked.stderr).toContain(`${SPEC_A}:1.`);
      expect(untracked.status).toBe(EXIT_FAILED);
      commitAll(root, {}, isolatedGitEnvironment(root));
      expect(changed(root)).toStrictEqual(untracked);
    });

    it('[TI-16] an id that only the newer main holds fails, in another spec and in the same one', () => {
      const root = branchedFrom({ [SPEC_A]: caseLine('KG-01', 'old') });
      commitAll(
        root,
        { [SPEC_A]: `${caseLine('KG-01', 'old')}${caseLine('KG-02', 'mine')}` },
        isolatedGitEnvironment(root),
      );
      mainAdds(root, { [SPEC_B]: caseLine('KG-02', 'theirs') });
      expect(changed(root).stderr).toContain(`also names the case at ${SPEC_B}:1.`);
      mainAdds(root, {
        [SPEC_A]: `${caseLine('KG-01', 'old')}${caseLine('KG-02', 'theirs')}`,
        [SPEC_B]: '',
      });
      const same = changed(root);
      expect(same.stderr).toContain(`also names the case at ${SPEC_A}:2.`);
      expect(same.status).toBe(EXIT_FAILED);
    });

    it('[TI-17] a new id passes beside old duplicates, and an id that main gave up is free', () => {
      const old = { [SPEC_A]: caseLine('KG-01', 'old'), [SPEC_B]: caseLine('KG-01', 'also old') };
      const root = branchedFrom({ ...old, 'c.spec.ts': caseLine('KG-07', 'renamed later') });
      expect(changed(root).stdout).toBe('check-test-ids: 0 added test ids, 0 duplicates\n');
      mainAdds(root, { 'c.spec.ts': caseLine('KG-08', 'renamed later') });
      writeTree(root, { 'd.spec.ts': `${caseLine('KG-07', 'mine')}${caseLine('KG-09', 'mine')}` });
      expect(changed(root)).toStrictEqual({
        status: 0,
        stdout: 'check-test-ids: 2 added test ids, 0 duplicates\n',
        stderr: '',
      });
    });

    it('[TI-18] an unknown base, a missing value and an unknown word exit 2 with one line', () => {
      const root = branchedFrom({ [SPEC_A]: caseLine('KG-01', 'old') });
      const noBase = run(['--changed'], root);
      expect(noBase.stderr).toContain('check-test-ids: git merge-base origin/main HEAD: ');
      expect(noBase.status).toBe(EXIT_BAD_INPUT);
      expect(run(['--changed', '--base'], root)).toMatchObject({
        status: EXIT_BAD_INPUT,
        stderr: 'check-test-ids: --base needs a commit\n',
      });
      expect(run(['--changed', '--all'], root).stderr).toBe(
        'check-test-ids: unknown argument: --all\n',
      );
      expect(run(['--changed', '--base', 'main', 'x'], root).stderr).toBe(
        'check-test-ids: unknown argument: x\n',
      );
    });
  });
});
