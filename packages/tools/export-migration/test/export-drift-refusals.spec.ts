import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { TreeError } from '../src/export-drift-error.ts';
import { main } from '../src/export-drift-report.ts';
import { readPinnedTree } from '../src/export-drift-tree.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { isolateGit, restoreEnvironment } from './support/export-drift-environment.ts';

const BUNDLES = 'docs/conversion';
const DEFAULT_PIN = '713030eef4e7151d84fde7cdd122917988b2bae9';
const USAGE = 'usage: --bundles <folder> --upstream <folder> [--pin <commit>] [--root <folder>]';

const DUMMY = 'noSuchName';

type Files = Readonly<Record<string, string>>;
type Tables = Readonly<Record<string, readonly string[]>>;
type Form = readonly [name: string, args: readonly string[]];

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
    BUNDLES,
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

function unusableForms(given: ReadonlyMap<string, string>): readonly Form[] {
  return [...given].flatMap(([name, value]): readonly Form[] => {
    const flag = `--${name}`;
    const others = [...given].flatMap(([other, kept]) =>
      other === name ? [] : [`--${other}`, kept],
    );
    const forms: readonly Form[] = [
      [`${flag} as the last argument`, [...others, flag]],
      [`${flag} with an empty value`, [flag, '', ...others]],
      [`${flag}= with an empty value`, [`${flag}=`, ...others]],
      [`${flag} before another option`, [flag, ...others]],
      [`${flag}= with an option as its value`, [`${flag}=--x`, ...others]],
    ];
    if (name === 'root') return forms;
    return [
      ...forms,
      [`${flag} absent`, others],
      [`${flag} after a bare --`, [...others, '--', flag, value]],
    ];
  });
}

async function resultsOf(
  forms: readonly Form[],
  cwd: string,
): Promise<Readonly<Record<string, Run>>> {
  const results: Record<string, Run> = {};
  for (const [name, args] of forms) results[name] = await run(args, cwd);
  return results;
}

function fetchCommand(dir: string, pin: string): string {
  return `git clone --filter=blob:none https://github.com/Effect-TS/effect.git ${dir} && git -C ${dir} checkout ${pin}`;
}

function holds(dir: string, object: string): boolean {
  const env = { ...process.env, GIT_NO_LAZY_FETCH: '1' };
  return spawnSync('git', ['-C', dir, 'cat-file', '-e', object], { env }).status === 0;
}

function promise(made: Fixture): void {
  const remote = path.join(folder, 'promisor');
  git(folder, ['clone', '--quiet', '--bare', '--no-hardlinks', made.checkout, remote]);
  git(remote, ['config', 'uploadpack.allowFilter', 'true']);
  git(remote, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);
  git(made.checkout, ['remote', 'add', 'origin', remote]);
  git(made.checkout, ['config', 'core.repositoryformatversion', '1']);
  git(made.checkout, ['config', 'extensions.partialClone', 'origin']);
  git(made.checkout, ['config', 'remote.origin.promisor', 'true']);
  git(made.checkout, ['config', 'remote.origin.partialclonefilter', 'blob:none']);
}

function expectToolError(result: Run, ...mentions: readonly string[]): void {
  expect(result.code).toBe(2);
  expect(result.out).toBe('');
  expect(result.err.startsWith('export-drift: ')).toBe(true);
  for (const mention of mentions) expect(result.err).toContain(mention);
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
  it('[ED-09] a folder that is not the top of a checkout is refused', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const empty = path.join(folder, 'empty');
    mkdirSync(empty);
    for (const dir of [path.join(folder, 'absent'), empty, path.join(made.checkout, 'packages')]) {
      const result = await run([
        '--root',
        made.root,
        '--bundles',
        BUNDLES,
        '--upstream',
        dir,
        '--pin',
        made.pin,
      ]);
      expectToolError(result, dir, fetchCommand(dir, made.pin));
    }
  });

  it('[ED-10] a checkout of another commit is refused', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const head = commit(made.checkout, { 'packages/fix/src/Gamma.ts': 'export const g = 1;\n' });
    const result = await run(argumentsOf(made));
    expectToolError(result, made.pin, head, fetchCommand(made.checkout, made.pin));
  });

  it('[ACL-52] a checkout that is not the pinned tree gives a TreeError failure, not a throw', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const head = commit(made.checkout, { 'packages/fix/src/Gamma.ts': 'export const g = 1;\n' });
    const moved = readPinnedTree(made.checkout, made.pin);
    expect(moved.kind).toBe('failure');
    const error = moved.kind === 'failure' ? moved.error : undefined;
    expect(error).toBeInstanceOf(TreeError);
    expect(error?.message).toContain(head);
    expect(error?.checkout).toBe(true);
    const absent = readPinnedTree(path.join(folder, 'absent'), made.pin);
    expect(absent.kind === 'failure' ? absent.error.checkout : undefined).toBe(true);
  });

  it('[ED-11] a root without the bundles folder is refused', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const bare = path.join(folder, 'bare');
    mkdirSync(bare);
    const result = await run([
      '--root',
      bare,
      '--bundles',
      BUNDLES,
      '--upstream',
      made.checkout,
      '--pin',
      made.pin,
    ]);
    expectToolError(result, 'docs/conversion');
  });

  it('[ED-12] the given checkout and the default pin are named when they are missing', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const absent = path.join(folder, 'absent');
    const result = await run(['--root', made.root, '--bundles', BUNDLES, '--upstream', absent]);
    expectToolError(result, absent, DEFAULT_PIN);
  });

  it('[ED-14] the report reads the pinned commit, not the working tree', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const clean = await reportOf(made);
    write(made.checkout, {
      'packages/fix/src/Alpha.ts': 'export const one = 1;\nexport const gained = 2;\n',
      'packages/fix/src/Untracked.ts': 'export const stray = 3;\n',
    });
    rmSync(path.join(made.checkout, 'packages/fix/src/Beta.ts'));
    expect(await reportOf(made)).toBe(clean);
  });

  it('[ED-15] a missing blob is an error that names the file and is never fetched', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const blob = git(made.checkout, ['rev-parse', `${made.pin}:packages/fix/src/Beta.ts`]);
    promise(made);
    rmSync(path.join(made.checkout, '.git/objects', blob.slice(0, 2), blob.slice(2)));
    expect(holds(made.checkout, blob)).toBe(false);
    expectToolError(await run(argumentsOf(made)), 'packages/fix/src/Beta.ts');
    expect(holds(made.checkout, blob)).toBe(false);
    expect(git(made.checkout, ['cat-file', 'blob', blob])).toBe('export const three = 3;');
    expect(holds(made.checkout, blob)).toBe(true);
  });

  it('[ED-23] a manifest that is not JSON ends the run without a clone command', async () => {
    const made = fixture({ ...SMALL, 'packages/fix/package.json': '{' }, SMALL_TABLES);
    const result = await run(argumentsOf(made));
    expectToolError(result, 'JSON');
    expect(result.err).not.toContain('git clone');
  });

  it('[ED-24] a missing source ends the run without a clone command', async () => {
    const made = fixture(pack('fix', { 'Alpha.ts': "export * from './gone.ts';" }), SMALL_TABLES);
    const result = await run(argumentsOf(made));
    expectToolError(result, 'fix/Alpha', './gone.ts');
    expect(result.err).not.toContain('git clone');
  });

  it('[ED-30] the drift report prints its usage for each unusable form of a location and reads each other form', async () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const { root, checkout, pin } = made;
    const given = new Map([
      ['root', root],
      ['bundles', BUNDLES],
      ['upstream', checkout],
    ]);
    const unusable: readonly Form[] = [
      ...unusableForms(given),
      ['an unknown option and no --bundles', ['--nope', '--root', root, '--upstream', checkout]],
    ];
    const usage: Run = { code: 2, out: '', err: `${USAGE}\n` };
    expect(await resultsOf(unusable, root)).toStrictEqual(
      Object.fromEntries(unusable.map(([name]) => [name, usage])),
    );

    const report: Run = { code: 0, out: await reportOf(made), err: '' };
    const locations = ['--bundles', BUNDLES, '--upstream', checkout, '--pin', pin];
    const usable: readonly Form[] = [
      [
        'each value after an equals sign',
        [`--root=${root}`, `--bundles=${BUNDLES}`, `--upstream=${checkout}`, `--pin=${pin}`],
      ],
      [
        'each location given twice',
        [
          '--root',
          'nowhere',
          '--bundles',
          'nowhere',
          '--upstream',
          'nowhere',
          ...argumentsOf(made),
        ],
      ],
      [
        'bundles as an absolute path',
        ['--bundles', `/${BUNDLES}`, '--upstream', checkout, '--pin', pin],
      ],
      [
        'upstream relative to the working folder',
        ['--bundles', BUNDLES, '--upstream', path.relative(root, checkout), '--pin', pin],
      ],
      ['no --root', locations],
    ];
    expect(await resultsOf(usable, root)).toStrictEqual(
      Object.fromEntries(usable.map(([name]) => [name, report])),
    );

    expect(
      await resultsOf(
        [
          ['an unknown option', ['--nope', ...locations]],
          ['a pin with no value', ['--bundles', BUNDLES, '--upstream', checkout, '--pin']],
        ],
        root,
      ),
    ).toStrictEqual({
      'an unknown option': { code: 2, out: '', err: "export-drift: Unknown option '--nope'\n" },
      'a pin with no value': {
        code: 2,
        out: '',
        err: "export-drift: Option '--pin <value>' argument missing\n",
      },
    });
  });
});
