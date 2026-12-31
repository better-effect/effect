import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';
import {
  checkGeneratedPaths,
  inspectGeneratedPaths,
  main,
  writeOxfmtBlock,
} from '../src/generated-paths.ts';
import type { GeneratedPathsSettings } from '../src/generated-paths.ts';

const CONFIG = 'config file.json';
const ARGS = ['--config', CONFIG];
const USAGE = 'usage: generated-paths --config <file> [--write]';
const BAD = 'invalid generated-paths settings';
const PATTERN = 'a/** linguist-generated generator=nx:build gate=ci:verify\r\n';
const FORMAT = JSON.stringify({ ignorePatterns: ['a/**'] });
const NO_GENERATOR =
  'attrs:1: a/** has no generator attribute; add generator=<reference> in one of these forms: nx:<target>, script:<path of package.json>:<script>, tool:pnpm, tool:rstest, tool:nx';
const NO_GATE =
  'attrs:1: a/** has no gate attribute; add gate=<reference> in one of these forms: spec:<path>, ci:<fragment of ci.yml or its setup action>, check:<target>';
const SETTINGS: GeneratedPathsSettings = {
  attributesFile: 'attrs',
  formatterConfig: 'format file.json',
  toolConfigs: [{ file: 'checks', key: 'first' }],
  manifest: 'manifest',
  workspaceConfig: 'workspace',
  projects: ['explicit'],
  projectFolders: ['modules'],
  ciFiles: ['workflow'],
  writeCommand: 'repair',
};

const temporary: string[] = [];
const captured = useConsoleCapture();
afterEach(() => {
  for (const root of temporary.splice(0)) rmSync(root, { recursive: true, force: true });
});

function put(root: string, name: string, content: string): void {
  const file = path.resolve(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function fixture(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'paths-'));
  temporary.push(root);
  put(root, CONFIG, `${JSON.stringify(SETTINGS)}\r\n`);
  put(root, 'attrs', PATTERN);
  put(root, SETTINGS.formatterConfig, FORMAT);
  put(root, 'checks', '{"first":[]}');
  put(root, 'workflow', 'verify');
  put(root, 'modules/app/project.json', '{"targets":{"build":{}}}');
  put(root, 'manifest', '{"packageManager":"pnpm@12"}');
  put(root, 'workspace', '{"targetDefaults":{"test":{}}}');
  put(root, 'explicit', '{"targets":{"check":{}}}');
  return root;
}

function contents(root: string): string {
  return readFileSync(path.resolve(root, SETTINGS.formatterConfig), 'utf8');
}

function inheriting<A>(slots: readonly A[], hole: number): readonly A[] {
  const list = [...slots];
  Object.setPrototypeOf(list, [...slots]);
  Reflect.deleteProperty(list, hole);
  return list;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const unbacked = (file: string, entry: string): string =>
  `${file}: ${entry} looks like a generated path that attrs does not list; add a line with generator and gate`;

describe('generated paths command', () => {
  it('[GP-4074-1] a stale block names the configured repair command', async () => {
    const root = fixture();
    put(root, SETTINGS.formatterConfig, '{}');
    expect(await checkGeneratedPaths(root, SETTINGS)).toStrictEqual([
      'format file.json: ignorePatterns lacks generated patterns; add a/** (run repair)',
    ]);
  });

  it('[GP-4074-2] missing, repeated and unknown arguments show usage (invalid)', async () => {
    const root = fixture();
    for (const args of [
      [],
      ['--write'],
      ['--config'],
      ['--config', ''],
      ['--config', '--write'],
      ['--config=x'],
      [...ARGS, '--write', '--write'],
      [...ARGS, ...ARGS],
      [...ARGS, '--extra'],
    ]) {
      captured.lines.splice(0);
      expect(await main(args, root)).toBe(2);
      expect(captured.lines).toStrictEqual([USAGE]);
    }
    expect(contents(root)).toBe(FORMAT);
  });

  it('[GP-4074-3] an unreadable or malformed config stops before the write (invalid)', async () => {
    const root = fixture();
    rmSync(path.join(root, CONFIG));
    const invalid = 'is not a generated-paths config';
    for (const [source, problem] of [
      [undefined, 'cannot be read'],
      ['', 'is not valid JSON; fix it by hand'],
      ['null', invalid],
      ['[]', invalid],
      ['{}', invalid],
      [JSON.stringify({ ...SETTINGS, projects: 'project' }), invalid],
      [JSON.stringify({ ...SETTINGS, attributesFile: '' }), invalid],
      [JSON.stringify({ ...SETTINGS, toolConfigs: [{ file: 'checks' }] }), invalid],
    ] as const) {
      if (source !== undefined) put(root, CONFIG, source);
      captured.lines.splice(0);
      expect(await main([...ARGS, '--write'], root)).toBe(2);
      expect(captured.lines).toStrictEqual([`${CONFIG} ${problem}`]);
      expect(contents(root)).toBe(FORMAT);
    }
    put(root, CONFIG, JSON.stringify({ ...SETTINGS, extra: 1 }));
    expect(await main(ARGS, root)).toBe(0);
  });

  it('[GP-4074-4] the entry returns 0, 1 and 2 and leaves both signal listeners alone', () => {
    const root = fixture();
    const entry = path.resolve(import.meta.dirname, '../src/main.ts');
    put(
      root,
      'observe.mjs',
      `process.on('newListener', name => {
      if (name === 'SIGINT' || name === 'SIGTERM') console.error('listener added');
    });`,
    );
    const start = (...args: readonly string[]) =>
      spawnSync(process.execPath, ['--import', './observe.mjs', entry, ...args], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: '' },
      });
    const clean = start(...ARGS);
    expect(clean.status, clean.stderr).toBe(0);
    expect(clean.stdout).toBe(
      'generated-paths: every generated pattern has a generator and a gate\n',
    );
    expect(clean.stderr).toBe('');
    const usage = start();
    expect(usage.status).toBe(2);
    expect(usage.stderr).toBe(`${USAGE}\n`);
    put(root, 'attrs', 'a/** linguist-generated');
    const findings = start(...ARGS);
    expect(findings.status).toBe(1);
    expect(findings.stderr).toBe(`${NO_GENERATOR}\n${NO_GATE}\n`);
  });

  it('[GP-4074-5] only the configured project folders contribute targets', async () => {
    const root = fixture();
    expect(await checkGeneratedPaths(root, SETTINGS)).toStrictEqual([]);
    const unlisted = { ...SETTINGS, projectFolders: [] };
    expect(await checkGeneratedPaths(root, unlisted)).toStrictEqual([
      'attrs:1: a/**: generator nx:build does not resolve',
    ]);
  });

  it('[GP-4074-7] absolute locations work for every reader and only the intended file changes', async () => {
    const root = fixture();
    const absolute = (file: string): string => path.resolve(root, file);
    const target = absolute(SETTINGS.formatterConfig);
    const decoy = (api: typeof path, base: string, file: string): string =>
      api.join(base, file.slice(api.parse(file).root.length));
    expect(decoy(path.win32, 'C:/case', 'C:/case/file')).toBe('C:\\case\\case\\file');
    expect(decoy(path.posix, '/case', '/case/file')).toBe('/case/case/file');
    const other = decoy(path, root, target);
    expect(other).not.toBe(target);
    put(root, other, 'untouched');
    put(
      root,
      'attrs',
      PATTERN +
        ['nx:check', 'nx:test', 'tool:pnpm']
          .map(
            (name, i) => `item${String(i)} linguist-generated generator=${name} gate=ci:verify\n`,
          )
          .join(''),
    );
    put(
      root,
      CONFIG,
      JSON.stringify({
        ...SETTINGS,
        attributesFile: absolute('attrs'),
        formatterConfig: target,
        projects: [absolute('explicit')],
        projectFolders: [absolute('modules')],
        workspaceConfig: absolute('workspace'),
        manifest: absolute('manifest'),
        toolConfigs: [{ file: absolute('checks'), key: 'first' }],
        ciFiles: [absolute('workflow')],
      }),
    );
    const args = ['--config', absolute(CONFIG)];
    expect(await main(['--write', ...args], root)).toBe(0);
    expect(captured.lines).toStrictEqual([
      `generated-paths: wrote the generated block of ${target}`,
    ]);
    expect(contents(root)).toBe(json({ ignorePatterns: ['a/**', 'item0', 'item1', 'item2'] }));
    expect(readFileSync(other, 'utf8')).toBe('untouched');
    expect(await main(args, root)).toBe(0);
  });

  it('[GP-4074-8] every list counts even on the formatter or on a repeated file', async () => {
    const root = fixture();
    put(root, 'checks', '{"first":["generated/one"],"second":[]}');
    put(root, SETTINGS.formatterConfig, '{"ignorePatterns":["a/**"],"other":["generated/two"]}');
    const first = { file: 'checks', key: 'first' };
    const toolConfigs = [
      first,
      { file: 'checks', key: 'second' },
      first,
      { file: SETTINGS.formatterConfig, key: 'other' },
    ];
    expect(await checkGeneratedPaths(root, { ...SETTINGS, toolConfigs })).toStrictEqual([
      unbacked('checks', 'generated/one'),
      unbacked('checks', 'generated/one'),
      unbacked('format file.json', 'generated/two'),
    ]);
  });

  it('[GP-4074-9] a changing getter cannot rename the file after a read', async () => {
    const root = fixture();
    put(root, 'attrs', 'a/** linguist-generated');
    const reads: string[] = [];
    const settings = {
      ...SETTINGS,
      get attributesFile() {
        reads.push('attrs');
        return reads.length === 1 ? 'attrs' : 'different';
      },
    };
    expect(await checkGeneratedPaths(root, settings)).toStrictEqual([NO_GENERATOR, NO_GATE]);
    expect(reads).toStrictEqual(['attrs']);
  });

  it('[GP-4074-10] unusable settings and arguments stop before any write (invalid)', async () => {
    const root = fixture();
    const revoked = Proxy.revocable(SETTINGS, {});
    revoked.revoke();
    const bad = Object.defineProperty({ file: 'checks', key: 'first' }, 'key', {
      get: (): string => decodeURIComponent('%'),
    });
    const sparse: string[] = [];
    sparse.length = 1;
    const invalid = [
      new Proxy(SETTINGS, { get: () => null }),
      { ...SETTINGS, projects: new Proxy(['x'], { get: () => -1 }) },
      { ...SETTINGS, ciFiles: sparse },
      { ...SETTINGS, toolConfigs: [new Proxy(bad, { get: () => null })] },
    ];
    for (const settings of [...invalid, revoked.proxy, { ...SETTINGS, toolConfigs: [bad] }]) {
      expect(await inspectGeneratedPaths(root, settings)).toStrictEqual({
        kind: 'input',
        message: BAD,
      });
      expect(await checkGeneratedPaths(root, settings)).toStrictEqual([BAD]);
      expect(await writeOxfmtBlock(root, settings)).toBe(BAD);
    }
    const args = Proxy.revocable(ARGS, {});
    args.revoke();
    expect(await main(args.proxy, root)).toBe(2);
    const changing = new Proxy(ARGS, { get: () => decodeURIComponent('%') });
    expect(await main(changing, root)).toBe(2);
    expect(captured.lines).toStrictEqual([USAGE, USAGE]);
    expect(contents(root)).toBe(FORMAT);
  });

  it('[GP-4074-11] changed inputs stop a pending write and a retry reads the latest contents', async () => {
    const root = fixture();
    const pending = writeOxfmtBlock(root, SETTINGS);
    put(root, SETTINGS.formatterConfig, '{"keep":"edit"}');
    expect(await pending).toBe('format file.json changed during write');
    expect(contents(root)).toBe('{"keep":"edit"}');
    const retry = writeOxfmtBlock(root, SETTINGS);
    put(root, 'attrs', `${PATTERN}\n`);
    expect(await retry).toBe('attrs changed during write');
    expect(await writeOxfmtBlock(root, SETTINGS)).toBeUndefined();
    expect(contents(root)).toBe(json({ keep: 'edit', ignorePatterns: ['a/**'] }));
  });

  it('[GP-4074-12] argument and nested settings getters supply only one value per slot', async () => {
    const root = fixture();
    const seen: string[] = [];
    function once<A>(key: string, value: A): A {
      if (seen.includes(key)) decodeURIComponent('%');
      seen.push(key);
      return value;
    }
    const args = new Proxy(ARGS, {
      get: (target, key): unknown => {
        const value: unknown = Reflect.get(target, key);
        return once(String(key), value);
      },
    });
    expect(await main(args, root)).toBe(0);
    expect(seen).toStrictEqual(['length', '0', '1']);
    const entry = {
      get file() {
        return once('file', 'checks');
      },
      get key() {
        return once('key', 'first');
      },
    };
    const settings = { ...SETTINGS, toolConfigs: [entry] };
    expect(await checkGeneratedPaths(root, settings)).toStrictEqual([]);
    expect(seen.slice(3)).toStrictEqual(['file', 'key']);
  });

  it('[GP-4074-13] only an absent project folder counts as empty (invalid)', async () => {
    const root = fixture();
    for (const folder of ['checks', 'x'.repeat(5000)]) {
      put(root, CONFIG, JSON.stringify({ ...SETTINGS, projectFolders: ['modules', folder] }));
      captured.lines.splice(0);
      expect(await main(ARGS, root)).toBe(2);
      expect(captured.lines).toStrictEqual([`${folder} cannot be read`]);
    }
    const missing = { ...SETTINGS, projectFolders: ['modules', 'absent'] };
    expect(await checkGeneratedPaths(root, missing)).toStrictEqual([]);
  });

  it('[GP-4074-14] an inherited argument or settings slot counts as missing (invalid)', async () => {
    const root = fixture();
    expect(await main(inheriting(ARGS, ARGS.length), root)).toBe(0);
    for (const hole of [0, 1, 2]) {
      captured.lines.splice(0);
      expect(await main(inheriting([...ARGS, '--write'], hole), root)).toBe(2);
      expect(await main(inheriting(['--write', ...ARGS], hole), root)).toBe(2);
      expect(captured.lines).toStrictEqual([USAGE, USAGE]);
    }
    for (const settings of [
      { ...SETTINGS, projects: inheriting(SETTINGS.projects, 0) },
      { ...SETTINGS, projectFolders: inheriting(SETTINGS.projectFolders, 0) },
      { ...SETTINGS, ciFiles: inheriting(SETTINGS.ciFiles, 0) },
      { ...SETTINGS, toolConfigs: inheriting(SETTINGS.toolConfigs, 0) },
    ]) {
      expect(await checkGeneratedPaths(root, settings)).toStrictEqual([BAD]);
      expect(await writeOxfmtBlock(root, settings)).toBe(BAD);
    }
    expect(contents(root)).toBe(FORMAT);
  });

  it('[GP-4074-15] a line break in the config name stays on one line of the error (invalid)', async () => {
    const root = fixture();
    for (const [end, shown] of [
      ['\n', '\\n'],
      ['\r', '\\r'],
      ['\r\n', '\\r\\n'],
    ] as const) {
      const file = `bad${end}name`;
      for (const [source, problem] of [
        [undefined, 'cannot be read'],
        ['{', 'is not valid JSON; fix it by hand'],
        ['{}', 'is not a generated-paths config'],
      ] as const) {
        if (source !== undefined) put(root, file, source);
        for (const mode of [[], ['--write']]) {
          captured.lines.splice(0);
          expect(await main(['--config', file, ...mode], root)).toBe(2);
          expect(captured.lines).toStrictEqual([`bad${shown}name ${problem}`]);
        }
      }
    }
    expect(contents(root)).toBe(FORMAT);
  });

  it('[GP-4074-16] only a declared script resolves, also for a name that every object has (invalid)', async () => {
    const root = fixture();
    for (const name of ['constructor', 'toString', '__proto__']) {
      const script = `script:manifest:${name}`;
      put(root, 'attrs', `a/** linguist-generated generator=${script} gate=ci:verify`);
      put(root, 'manifest', '{"scripts":{}}');
      expect(await checkGeneratedPaths(root, SETTINGS)).toStrictEqual([
        `attrs:1: a/**: generator ${script} does not resolve`,
      ]);
      put(root, 'manifest', `{"scripts":{"${name}":"node gen.ts"}}`);
      expect(await checkGeneratedPaths(root, SETTINGS)).toStrictEqual([]);
    }
  });
});
