import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { main } from '../src/export-drift-report.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { isolateGit, restoreEnvironment } from './support/export-drift-environment.ts';

const MISSING = 'exports no table names';
const UNKNOWN = 'rows the release does not export';
const UNTABLED = 'modules without a table';
const LACKING = 'table modules the release lacks';
const OUTSIDE = 'modules that re-export a package outside the release';
const GROUPED = 'modules covered by a grouping row';
const DUMMY = 'noSuchName';

type Files = Readonly<Record<string, string>>;
type Tables = Readonly<Record<string, readonly string[]>>;

interface Fixture {
  readonly root: string;
  readonly checkout: string;
  readonly pin: string;
}

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

let folder = '';

function write(base: string, files: Files): void {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(base, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

function git(dir: string, args: readonly string[], input?: string): string {
  const identity = ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid'];
  return execFileSync('git', ['-C', dir, ...identity, '-c', 'commit.gpgsign=false', ...args], {
    encoding: 'utf8',
    ...(input === undefined ? {} : { input }),
  }).trim();
}

function commit(dir: string, files: Files): string {
  write(dir, files);
  git(dir, ['add', '--', ...Object.keys(files)]);
  git(dir, ['commit', '--quiet', '--message', 'fixture']);
  return git(dir, ['rev-parse', 'HEAD']);
}

function manifest(name: string, exports?: unknown): string {
  return `${JSON.stringify({ name, ...(exports === undefined ? {} : { exports }) })}\n`;
}

function pack(dir: string, sources: Files, name: string = dir, exports?: unknown): Files {
  const entries = Object.entries(sources).map(([file, text]): [string, string] => [
    `packages/${dir}/src/${file}`,
    `${text}\n`,
  ]);
  return {
    [`packages/${dir}/package.json`]: manifest(name, exports),
    ...Object.fromEntries(entries),
  };
}

function bundle(tables: Tables): string {
  const modules = Object.entries(tables).map(([id, cells]) =>
    [
      `<!-- file: api/packages/${id}.md -->`,
      `# ${id}`,
      'Upstream purpose: a fixture',
      'Module disposition: core',
      '',
      `## Exports (${String(cells.length)})`,
      '',
      '| Export | Kind | Disposition | better-effect equivalent | Note |',
      '|---|---|---|---|---|',
      ...cells.map((cell) => `| ${cell} | const | \`core\` | none | fixture |`),
      '',
    ].join('\n'),
  );
  return `# Fixture bundle\n\n${modules.join('\n')}`;
}

const quoted = (name: string): string => `\`${name}\``;

function fixture(files: Files, tables: Tables, name = 'case'): Fixture {
  const root = path.join(folder, name, 'root');
  const checkout = path.join(folder, name, 'checkout');
  write(root, { 'docs/conversion/C01-fixture-01.md': bundle(tables) });
  mkdirSync(checkout, { recursive: true });
  git(checkout, ['init', '--quiet']);
  return { root, checkout, pin: commit(checkout, files) };
}

function argumentsOf(made: Fixture): readonly string[] {
  return [
    '--root',
    made.root,
    '--bundles',
    'docs/conversion',
    '--upstream',
    made.checkout,
    '--pin',
    made.pin,
  ];
}

const capture = useConsoleCapture();

const linesOf = (entries: readonly string[]): string => entries.map((line) => `${line}\n`).join('');

async function run(args: readonly string[], cwd: string = folder): Promise<Run> {
  capture.logs.splice(0);
  capture.errors.splice(0);
  const code = await main(args, cwd);
  return { code, out: linesOf(capture.logs), err: linesOf(capture.errors) };
}

async function reportOf(made: Fixture): Promise<string> {
  const result = await run(argumentsOf(made));
  expect({ code: result.code, err: result.err }).toStrictEqual({ code: 0, err: '' });
  expect(result.out.split('\n')[0]).toBe(`export drift against ${made.pin}`);
  return result.out;
}

function dummyTables(ids: readonly string[]): Tables {
  return Object.fromEntries(ids.map((id) => [id, [quoted(DUMMY)]]));
}

function section(report: string, title: string): readonly string[] {
  const lines = report.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`${title}: `));
  expect(start).toBeGreaterThan(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith('  '));
  const entries = rest.slice(0, end === -1 ? rest.length : end).map((line) => line.slice(2));
  expect(lines[start]).toBe(`${title}: ${String(entries.length)}`);
  return entries;
}

const SMALL: Files = pack('fix', {
  'Alpha.ts': 'export const one = 1;\nexport const two = 2;',
  'Beta.ts': 'export const three = 3;',
});

beforeEach(() => {
  isolateGit();
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'export-drift-')));
});

afterEach(() => {
  restoreEnvironment();
  rmSync(folder, { recursive: true, force: true });
});

describe('export-drift', () => {
  it('[ED-01] an export that no row of its module names is listed', async () => {
    const made = fixture(SMALL, { 'fix/Alpha': [quoted('one')], 'fix/Beta': [quoted('three')] });
    expect(section(await reportOf(made), MISSING)).toStrictEqual(['fix/Alpha.two']);
  });

  it('[ED-02] a row that names nothing the release exports is listed', async () => {
    const made = fixture(SMALL, {
      'fix/Alpha': [quoted('one'), quoted('two'), quoted('ghost')],
      'fix/Beta': [quoted('three')],
    });
    expect(section(await reportOf(made), UNKNOWN)).toStrictEqual(['fix/Alpha.ghost']);
  });

  it('[ED-03] modules without a table and tables without a module are listed', async () => {
    const made = fixture(SMALL, {
      'fix/Beta': [quoted('three')],
      'fix/Gone': [quoted('old')],
    });
    const report = await reportOf(made);
    const untabled = section(report, UNTABLED);
    expect(untabled).toHaveLength(1);
    expect(untabled[0]).toMatch(/^fix\/Alpha\D+2\D*$/);
    expect(section(report, LACKING)).toStrictEqual(['fix/Gone']);
  });

  it('[ED-04] a grouping row covers its module', async () => {
    const made = fixture(SMALL, {
      'fix/Alpha': [quoted('*Fixture'), quoted('ghost')],
      'fix/Beta': [quoted('three')],
    });
    const report = await reportOf(made);
    expect(section(report, MISSING)).toStrictEqual([]);
    expect(section(report, UNKNOWN)).toStrictEqual([]);
    expect(report.split('\n')).toContain(`${GROUPED}: 1`);
  });

  it('[ED-05] an internal declaration is never drift', async () => {
    const files = pack('fix', {
      'Hidden.ts': '/** @internal */\nexport const secret = 1;\nexport const open = 2;',
      'Named.ts': "export * from './Hidden.ts';",
      'Silent.ts': "export * from './Hidden.ts';",
    });
    const made = fixture(files, {
      'fix/Hidden': [quoted('open')],
      'fix/Named': [quoted('open'), quoted('secret')],
      'fix/Silent': [quoted('open')],
    });
    const report = await reportOf(made);
    expect(section(report, MISSING)).toStrictEqual([]);
    expect(section(report, UNKNOWN)).toStrictEqual([]);
  });

  it('[ED-06] a name cell with a kind or a destructuring counts for its names', async () => {
    const files = pack('fix', {
      'Kinds.ts': [
        'export class Config {}',
        'const table = { $match: 1, Added: 2 };',
        'export const { $match: match, Added } = table;',
      ].join('\n'),
    });
    const made = fixture(files, {
      'fix/Kinds': ['`Config` (class)', quoted('{ $match: match, Added }')],
    });
    const report = await reportOf(made);
    expect(section(report, MISSING)).toStrictEqual([]);
    expect(section(report, UNKNOWN)).toStrictEqual([]);
  });

  it('[ED-07] every export form is read', async () => {
    const files = {
      ...pack('fix', {
        'Forms.ts': [
          'const first = 1;',
          'export { first as renamed };',
          "export * as Space from './Other.ts';",
          'export default 2;',
          'export const { left, right: other } = { left: 3, right: 4 };',
        ].join('\n'),
        'Other.ts': 'export const plain = 5;',
        'Types.d.ts': 'export declare const typed: number;',
        'internal/secret.ts': 'export const buried = 6;',
      }),
      ...pack('group', { 'Top.ts': 'export const top = 7;' }),
      ...pack('group/leaf', { 'Deep.ts': 'export const deep = 8;' }, 'group-leaf'),
    };
    const ids = ['fix/Forms', 'fix/Other', 'fix/Types', 'group/Top', 'group/leaf/Deep'];
    const report = await reportOf(fixture(files, dummyTables(ids)));
    expect(section(report, MISSING)).toStrictEqual([
      'fix/Forms.Space',
      'fix/Forms.default',
      'fix/Forms.left',
      'fix/Forms.other',
      'fix/Forms.renamed',
      'fix/Other.plain',
      'fix/Types.typed',
      'group/Top.top',
      'group/leaf/Deep.deep',
    ]);
    expect(section(report, UNTABLED)).toStrictEqual([]);
    expect(section(report, LACKING)).toStrictEqual([]);
    expect(report).not.toContain('buried');
    expect(report).not.toContain('internal/');
  });

  it('[ED-08] drift of any kind is a report, not a failure', async () => {
    const files = pack('fix', {
      'Both.ts': 'export const zulu = 1;\nexport const Yankee = 2;',
      'alone.ts': 'export const a = 3;',
      'Zeta.ts': 'export const z = 4;',
      'outA.ts': "export * from 'outside';",
      'OutB.ts': "export * from 'outside';",
    });
    const made = fixture(files, {
      'fix/Both': [quoted('victor'), quoted('Uniform')],
      'fix/lost': [quoted('old')],
      'fix/Missing': [quoted('old')],
    });
    const report = await reportOf(made);
    for (const title of [UNTABLED, LACKING, MISSING, UNKNOWN]) {
      const entries = section(report, title);
      expect(entries.length).toBeGreaterThanOrEqual(2);
      expect(entries).toStrictEqual([...entries].toSorted());
    }
    expect(section(report, LACKING)).toStrictEqual(['fix/Missing', 'fix/lost']);
    expect(section(report, MISSING)).toStrictEqual(['fix/Both.Yankee', 'fix/Both.zulu']);
    expect(section(report, UNKNOWN)).toStrictEqual(['fix/Both.Uniform', 'fix/Both.victor']);
    const outside = section(
      await reportOf(fixture(files, dummyTables(['fix/outA', 'fix/OutB']), 'outside')),
      OUTSIDE,
    );
    expect(outside).toStrictEqual(['fix/OutB', 'fix/outA']);
  });

  it('[ED-25] a module that reaches an outside package through stars is marked', async () => {
    const files = {
      ...pack(
        'carrier',
        { 'index.ts': "export * from 'outside';" },
        'fixture-carrier',
        './src/index.ts',
      ),
      ...pack('fix', {
        'internal/bridge.ts': "export * from 'fixture-carrier';",
        'near.ts': "export * from './internal/bridge.ts';",
        'far.ts': "export * from './near.ts';",
        'space.ts': "export * as carrier from 'fixture-carrier';",
      }),
    };
    const ids = ['carrier/index', 'fix/far', 'fix/near', 'fix/space'];
    const report = await reportOf(fixture(files, dummyTables(ids)));
    expect(section(report, OUTSIDE)).toStrictEqual(['carrier/index', 'fix/far', 'fix/near']);
    expect(section(report, UNKNOWN)).toStrictEqual([`fix/space.${DUMMY}`]);
  });

  it('[ED-26] modules that star each other share the outside mark', async () => {
    const files = pack('fix', {
      'cycA.ts': "export * from './cycB.ts';",
      'cycB.ts': "export * from './cycC.ts';",
      'cycC.ts': "export * from './cycA.ts';\nexport * from 'outside';",
      'loopA.ts': "export * from './loopB.ts';",
      'loopB.ts': "export * from './loopA.ts';",
    });
    const ids = ['fix/cycA', 'fix/cycB', 'fix/cycC', 'fix/loopA', 'fix/loopB'];
    const report = await reportOf(fixture(files, dummyTables(ids)));
    expect(section(report, OUTSIDE)).toStrictEqual(['fix/cycA', 'fix/cycB', 'fix/cycC']);
    expect(section(report, UNKNOWN)).toStrictEqual([`fix/loopA.${DUMMY}`, `fix/loopB.${DUMMY}`]);
  });

  it('[ED-27] a name re-exported by name from an outside star is exported', async () => {
    const files = pack('fix', {
      'wrapper.ts': "export * from 'outside';",
      'picked.ts': "export { borrowed } from './wrapper.ts';",
      'renamed.ts': "import { borrowed as own } from './wrapper.ts';\nexport { own as taken };",
      'far.ts': "export * from './picked.ts';",
    });
    const made = fixture(files, {
      'fix/far': [quoted('borrowed'), quoted(DUMMY)],
      'fix/picked': [quoted('borrowed'), quoted(DUMMY)],
      'fix/renamed': [quoted('taken'), quoted(DUMMY)],
    });
    const report = await reportOf(made);
    expect(section(report, OUTSIDE)).toStrictEqual(['fix/wrapper']);
    expect(section(report, MISSING)).toStrictEqual([]);
    expect(section(report, UNKNOWN)).toStrictEqual([
      `fix/far.${DUMMY}`,
      `fix/picked.${DUMMY}`,
      `fix/renamed.${DUMMY}`,
    ]);
  });

  it('[ED-28] a name that no outside star can give stays unknown', async () => {
    const files = pack('fix', {
      'plain.ts': 'export const kept = 1;',
      'inner.ts': "export * from './plain.ts';",
      'wrapper.ts': "export * from 'outside';",
      'missing.ts': "export { ghost } from './inner.ts';",
      'fallen.ts': "export { default } from './wrapper.ts';",
    });
    const made = fixture(files, {
      'fix/fallen': [quoted('default')],
      'fix/missing': [quoted('ghost')],
    });
    expect(section(await reportOf(made), UNKNOWN)).toStrictEqual([
      'fix/fallen.default',
      'fix/missing.ghost',
    ]);
  });

  it('[ED-29] a declaration of the release wins over an outside star', async () => {
    const files = pack('fix', {
      'a.ts': 'export const x = 1;\n/** @internal */\nexport const buried = 2;',
      'b.ts': 'export const x = 3;',
      'mixed.ts': "export * from 'outside';\nexport * from './a.ts';",
      'clash.ts': "export * from 'outside';\nexport * from './a.ts';\nexport * from './b.ts';",
      'one.ts': "export { buried, x } from './mixed.ts';",
      'two.ts': "export { x } from './clash.ts';",
    });
    const made = fixture(files, { 'fix/one': [quoted(DUMMY)], 'fix/two': [quoted('x')] });
    const report = await reportOf(made);
    expect(section(report, MISSING)).toStrictEqual(['fix/one.x']);
    expect(section(report, UNKNOWN)).toStrictEqual([`fix/one.${DUMMY}`, 'fix/two.x']);
  });
});
