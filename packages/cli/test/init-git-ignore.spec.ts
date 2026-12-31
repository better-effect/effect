import { Buffer } from 'node:buffer';
import { readFile, readlink, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runInit } from '../src/init/stage.ts';
import type { InitResult } from '../src/init/stage.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import { at } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  commitAll,
  failingWritePorts,
  git,
  makeProject,
  readFileText,
  realPorts,
  status,
} from './support/project.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formattedArgs,
  formatterWorld,
  record,
} from './support/upgrade-format.ts';

afterAll(cleanupProjects);

const ROOT = '/work/app';
const STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const REPORT = 'be-check.jsonl';
const IGNORE = '.gitignore';
const ADDED_LINE = 'init: .gitignore = added be-check.jsonl (check writes its findings to it)';
const BY_HAND = '; add the line be-check.jsonl to it by hand';
const NOT_UTF8 = 'it is not UTF-8 text: save it as UTF-8';
const LINKED = 'it is a link, and git does not follow it: replace the link with a file';
const KIT_LINE =
  'init: kit = @better-effect/kit not in package.json (the dependency stage adds it)';

const init = async (dir: string, ports: Ports = realPorts): Promise<InitResult> =>
  valueOfOp(runInit(dir, ports, STYLE));

const ignoreLines = (result: InitResult): readonly string[] =>
  result.lines.filter((line) => line.startsWith('init: .gitignore'));

async function repository(files: Readonly<Record<string, string>> = {}): Promise<string> {
  const dir = await makeProject({ 'package.json': '{"name":"app"}', ...files });
  commitAll(dir);
  return dir;
}

async function expectAdded(dir: string, text: string): Promise<void> {
  const result = await init(dir);
  expect(await realPorts.fs.exists(join(dir, IGNORE))).toBe(true);
  expect(await readFileText(dir, IGNORE)).toBe(text);
  expect(result.changedFiles).toStrictEqual([IGNORE]);
  expect(ignoreLines(result)).toStrictEqual([ADDED_LINE]);
}

async function expectKept(dir: string, text: string): Promise<void> {
  const result = await init(dir);
  expect(await readFileText(dir, IGNORE)).toBe(text);
  expect(result.changedFiles).toStrictEqual([]);
  expect(ignoreLines(result)).toStrictEqual([]);
}

async function expectRefused(dir: string, reason: string): Promise<void> {
  const result = await init(dir);
  expect(result.changedFiles).toStrictEqual([]);
  expect(ignoreLines(result)).toStrictEqual([
    `init: .gitignore was not changed: ${reason}${BY_HAND}`,
  ]);
  expect(result.lines).toContain(KIT_LINE);
}

describe('[init-git-ignore] the report of check', { timeout: PIPELINE_TEST_TIMEOUT_MS }, () => {
  it('[GI-01] a new .gitignore keeps the tree clean after check wrote its report', async () => {
    const dir = await repository();
    await expectAdded(dir, 'be-check.jsonl\n');
    git(dir, 'add', IGNORE);
    git(dir, 'commit', '-q', '-m', 'ignore');
    await writeFile(join(dir, REPORT), '{}\n');
    expect(status(dir)).toBe('');
  });

  it('[GI-02] [regression] a .gitignore that matches the report is not changed', async () => {
    for (const text of ['be-check.jsonl\n', '/be-check.jsonl\n', '*.jsonl\r\n', 'be-*']) {
      await expectKept(await repository({ [IGNORE]: text }), text);
    }
  });

  it('[GI-03] a second run changes nothing, in a git repository and outside one', async () => {
    const outside = await makeProject({ 'package.json': '{"name":"app"}' });
    for (const dir of [await repository(), outside]) {
      await expectAdded(dir, 'be-check.jsonl\n');
      await expectKept(dir, 'be-check.jsonl\n');
    }
  });

  it('[GI-04] the line goes after the text of the user, with the same line ends', async () => {
    const rows = [
      ['dist/\n', 'dist/\nbe-check.jsonl\n'],
      ['dist/', 'dist/\nbe-check.jsonl\n'],
      ['dist/\r\nout/', 'dist/\r\nout/\r\nbe-check.jsonl\r\n'],
      ['# be-check.jsonl\n', '# be-check.jsonl\nbe-check.jsonl\n'],
      ['\uFEFF# café\n', '\uFEFF# café\nbe-check.jsonl\n'],
    ] as const;
    for (const [before, after] of rows) {
      await expectAdded(await repository({ [IGNORE]: before }), after);
    }
  });

  it('[GI-05] a failed write names the file and the line, and init goes on', async () => {
    const dir = await repository({ [IGNORE]: 'dist/\n' });
    const result = await init(
      dir,
      failingWritePorts((path) => path.includes(IGNORE)),
    );
    const [line = '', ...others] = ignoreLines(result);
    expect(others).toStrictEqual([]);
    expect(line).toContain('init: .gitignore was not changed: disk full');
    expect(line.endsWith(BY_HAND)).toBe(true);
    expect(result.lines).toContain(KIT_LINE);
    expect(result.stopped?.cause).toBeUndefined();
    expect(result.changedFiles).toStrictEqual([]);
    expect(await readFileText(dir, IGNORE)).toBe('dist/\n');
  });

  it('[GI-06] a .gitignore that cannot be read is reported and not replaced', async () => {
    const dir = await repository({ '.gitignore/keep': 'mine' });
    const result = await init(dir);
    const [line = ''] = ignoreLines(result);
    expect(line).toContain('init: .gitignore was not changed: readText');
    expect(line.endsWith(BY_HAND)).toBe(true);
    expect(result.changedFiles).toStrictEqual([]);
    expect(await readFileText(dir, '.gitignore/keep')).toBe('mine');
  });

  it('[GI-07] a private ignore file of the user does not count', async () => {
    const dir = await repository({ 'private-ignore': '*.jsonl\n' });
    git(dir, 'config', 'core.excludesFile', join(dir, 'private-ignore'));
    await expectAdded(dir, 'be-check.jsonl\n');
  });

  it('[GI-08] [regression] a tracked report with a matching pattern adds no line', async () => {
    const dir = await repository({ [REPORT]: '{}\n' });
    await writeFile(join(dir, IGNORE), '*.jsonl\n');
    await expectKept(dir, '*.jsonl\n');
  });

  it('[GI-09] [regression] airlocks that stop init leave .gitignore alone', async () => {
    const dir = await repository({ 'package.json': '{"name":"app","dependencies":{"pg":"8"}}' });
    const result = await init(
      dir,
      failingWritePorts((path) => path.includes('airlocks')),
    );
    expect(result.stopped?.cause).toBeInstanceOf(Error);
    expect(result.changedFiles).toStrictEqual([]);
    expect(await realPorts.fs.exists(join(dir, IGNORE))).toBe(false);
  });

  it('[GI-10] upgrade notes the change and gives the formatter no .gitignore', async () => {
    const world = formatterWorld([], ['oxfmt']);
    const { exec } = world.ports;
    const ports: Ports = {
      ...world.ports,
      exec: {
        run: async (command, args, cwd, options) =>
          args.includes('check-ignore')
            ? Promise.resolve({ code: 1, stdout: '', stderr: '' })
            : exec.run(command, args, cwd, options),
      },
    };
    const choices = { codemodChanged: ['src/index.ts'], generated: [], install: INSTALLED };
    const stages = fakeStages([], { findings: 0 }, choices);
    await valueOfOp(upgrade({ ...FAKE_BASE, stages }, ports));
    expect(world.files.get(at(ROOT, IGNORE))).toBe('be-check.jsonl\n');
    expect(record(world).notes).toContain(ADDED_LINE);
    const formatted = formattedArgs(world).flat();
    expect(formatted).toContain(at(ROOT, 'src/index.ts'));
    expect(formatted).not.toContain(at(ROOT, IGNORE));
  });

  it('[GI-11] a .gitignore that is not UTF-8 text keeps its bytes and is reported', async () => {
    const rows = [
      Buffer.from('# café\ndist/\n', 'latin1'),
      Buffer.from('\uFEFFdist/\r\n', 'utf16le'),
      Buffer.from('dist/\r\n', 'utf16le'),
    ];
    for (const bytes of rows) {
      const dir = await repository();
      await writeFile(join(dir, IGNORE), bytes);
      await expectRefused(dir, NOT_UTF8);
      expect(await readFile(join(dir, IGNORE), 'hex')).toBe(bytes.toString('hex'));
    }
  });

  it('[GI-12] a .gitignore that is a link stays a link and is reported', async () => {
    const rows: readonly Readonly<Record<string, string>>[] = [
      { shared: 'dist/\n' },
      { shared: 'be-check.jsonl\n' },
      {},
    ];
    for (const files of rows) {
      const dir = await repository(files);
      await symlink('shared', join(dir, IGNORE));
      const before = status(dir);
      await expectRefused(dir, LINKED);
      expect(await readlink(join(dir, IGNORE))).toBe('shared');
      expect(status(dir)).toBe(before);
    }
  });
});
