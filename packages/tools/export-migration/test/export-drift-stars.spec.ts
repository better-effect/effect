import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { main } from '../src/export-drift-report.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { isolateGit, restoreEnvironment } from './support/export-drift-environment.ts';

const SOURCE_FOLDER = path.resolve(import.meta.dirname, '../src');

const MISSING = 'exports no table names';
const UNKNOWN = 'rows the release does not export';

const LACKING = 'table modules the release lacks';
const OUTSIDE = 'modules that re-export a package outside the release';

const DUMMY = 'noSuchName';
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const COLOR_VARIABLES: ReadonlySet<string> = new Set(['FORCE_COLOR', 'NO_COLOR']);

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

function namesOf(report: string, id: string): readonly string[] {
  return section(report, MISSING)
    .filter((entry) => entry.startsWith(`${id}.`))
    .map((entry) => entry.slice(id.length + 1));
}

function expectToolError(result: Run, ...mentions: readonly string[]): void {
  expect(result.code).toBe(2);
  expect(result.out).toBe('');
  expect(result.err.startsWith('export-drift: ')).toBe(true);
  for (const mention of mentions) expect(result.err).toContain(mention);
}

const BARRELS: Files = {
  'a.ts': 'export const x = 1;\nexport const y = 2;\nexport default 3;',
  'b.ts': 'export const x = 4;',
  'c.ts': "export { x } from './a.ts';",
  'conflict.ts': "export * from './a.ts';\nexport * from './b.ts';",
  'same.ts': "export * from './a.ts';\nexport * from './c.ts';",
  'explicit.ts': "export * from './a.ts';\nexport * from './b.ts';\nexport const x = 5;",
  'outer.ts': "export * from './conflict.ts';\nexport const z = 6;",
  'base.ts': 'export const kept = 7;',
  'other.ts': 'export const elsewhere = 8;',
  'n1.ts': "export * as N from './base.ts';",
  'n2.ts': "import * as ns from './base.ts';\nexport { ns as N };",
  'n3.ts': "export * as N from './other.ts';",
  'nsmix.ts': "export * from './n1.ts';\nexport * from './n2.ts';",
  'nsdiff.ts': "export * from './n1.ts';\nexport * from './n3.ts';",
};

const SHARED_EXPORTS = {
  '.': './src/index.ts',
  './feature/*': './src/feature/broad-*.ts',
  './feature/*.js': './src/feature/*.ts',
  './*': './src/*.ts',
  './hidden/*': null,
};

const SHARED: Files = pack(
  'shared',
  {
    'index.ts': 'export const rootName = 1;',
    'plain.ts': 'export const plainName = 2;',
    'feature/item.ts': 'export const narrow = 3;',
    'feature/broad-item.js.ts': 'export const broad = 4;',
  },
  'fixture-shared',
  SHARED_EXPORTS,
);

function cycle(first: string, second: string): Files {
  return pack('fix', {
    [`${first}.ts`]: `export * from './${second}.ts';\nexport const p = 1;`,
    [`${second}.ts`]: `export * from './${first}.ts';\nexport const q = 2;`,
    'top.ts': `export * from './${second}.ts';`,
  });
}

const SMALL: Files = pack('fix', {
  'Alpha.ts': 'export const one = 1;\nexport const two = 2;',
  'Beta.ts': 'export const three = 3;',
});

const SMALL_TABLES: Tables = { 'fix/Alpha': [quoted('one'), quoted(DUMMY)] };

beforeEach(() => {
  isolateGit();
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'export-drift-')));
});

afterEach(() => {
  restoreEnvironment();
  rmSync(folder, { recursive: true, force: true });
});

describe('export-drift', () => {
  it('[ED-16] star re-exports follow the rules of ES modules', async () => {
    const barrels = ['conflict', 'same', 'explicit', 'outer', 'nsmix', 'nsdiff'];
    const report = await reportOf(
      fixture(pack('fix', BARRELS), dummyTables(barrels.map((name) => `fix/${name}`))),
    );
    expect(
      Object.fromEntries(barrels.map((name) => [name, namesOf(report, `fix/${name}`)])),
    ).toStrictEqual({
      conflict: ['y'],
      same: ['x', 'y'],
      explicit: ['x', 'y'],
      outer: ['y', 'z'],
      nsmix: ['N'],
      nsdiff: [],
    });
  });

  it('[ED-17] a star of a package of the checkout resolves through its exports map', async () => {
    const files = {
      ...SHARED,
      ...pack(
        'conditional',
        { 'typed.ts': 'export const typedName = 5;', 'other.ts': 'export const otherName = 6;' },
        'fixture-conditional',
        {
          '.': { types: './src/typed.ts', import: './src/other.ts' },
        },
      ),
      ...pack('fix', {
        'viaRoot.ts': "export * from 'fixture-shared';",
        'viaPattern.ts': "export * from 'fixture-shared/plain';",
        'viaFeature.ts': "export * from 'fixture-shared/feature/item.js';",
        'viaCondition.ts': "export * from 'fixture-conditional';",
      }),
    };
    const ids = ['fix/viaRoot', 'fix/viaPattern', 'fix/viaFeature', 'fix/viaCondition'];
    const report = await reportOf(fixture(files, dummyTables(ids)));
    expect(ids.map((id) => namesOf(report, id))).toStrictEqual([
      ['rootName'],
      ['plainName'],
      ['narrow'],
      ['typedName'],
    ]);
  });

  it('[ED-17] a subpath that the exports map does not give is an error', async () => {
    const narrow = pack('narrow', { 'index.ts': 'export const only = 1;' }, 'fixture-narrow', {
      '.': './src/index.ts',
    });
    const specifiers = [
      'fixture-narrow/unlisted',
      'fixture-shared/hidden/thing',
      'fixture-shared/absent',
    ];
    for (const [index, specifier] of specifiers.entries()) {
      const files = {
        ...SHARED,
        ...narrow,
        ...pack('fix', { 'broken.ts': `export * from '${specifier}';` }),
      };
      const made = fixture(files, dummyTables(['fix/broken']), `broken-${String(index)}`);
      expectToolError(await run(argumentsOf(made)), 'fix/broken', specifier);
    }
  });

  it('[ED-18] a star of a package outside the release marks its module', async () => {
    const files = pack('fix', { 'wrapper.ts': "export * from 'outside';" });
    const report = await reportOf(fixture(files, { 'fix/wrapper': [quoted('borrowed')] }));
    expect(section(report, OUTSIDE)).toStrictEqual(['fix/wrapper']);
    expect(section(report, LACKING)).toStrictEqual([]);
    expect(section(report, UNKNOWN)).toStrictEqual([]);
  });

  it('[ED-19] a replacement ref cannot swap the pinned content', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const clean = await reportOf(made);
    const pinned = git(made.checkout, ['rev-parse', `${made.pin}:packages/fix/src/Alpha.ts`]);
    const swapped = git(
      made.checkout,
      ['hash-object', '-w', '--stdin'],
      'export const swapped = 1;\n',
    );
    git(made.checkout, ['replace', pinned, swapped]);
    expect(await reportOf(made)).toBe(clean);
  });

  it('[ED-20] modules that star each other share their names', async () => {
    const orders: readonly (readonly [string, string])[] = [
      ['cycA', 'cycB'],
      ['zcyc', 'acyc'],
    ];
    for (const [first, second] of orders) {
      const ids = [`fix/${first}`, `fix/${second}`, 'fix/top'];
      const report = await reportOf(fixture(cycle(first, second), dummyTables(ids), first));
      expect(ids.map((id) => namesOf(report, id))).toStrictEqual([
        ['p', 'q'],
        ['p', 'q'],
        ['p', 'q'],
      ]);
    }
  });

  it('[ED-21] the command works through a linked folder', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const link = path.join(folder, 'scripts');
    symlinkSync(SOURCE_FOLDER, link, 'dir');
    const command = spawnSync(
      process.execPath,
      [SOURCE_CONDITION, path.join(link, 'export-drift.ts'), ...argumentsOf(made)],
      { encoding: 'utf8' },
    );
    expect(command.status).toBe(0);
    const direct = await run(argumentsOf(made));
    expect({ status: command.status, stdout: command.stdout }).toStrictEqual({
      status: direct.code,
      stdout: direct.out,
    });
  });

  it('[ED-22] [regression] importing the report module runs nothing', () => {
    const module = pathToFileURL(path.join(SOURCE_FOLDER, 'export-drift-report.ts')).href;
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !COLOR_VARIABLES.has(name)),
    );
    const result = spawnSync(
      process.execPath,
      [
        SOURCE_CONDITION,
        '--disable-warning=ExperimentalWarning',
        '--input-type=module',
        '-e',
        `await import(${JSON.stringify(module)})`,
        path.join(folder, 'missing/path'),
      ],
      { encoding: 'utf8', env },
    );
    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toStrictEqual({
      status: 0,
      stdout: '',
      stderr: '',
    });
  });
});
