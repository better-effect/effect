import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  hasDirectoryEntry,
  listDirectory,
  parseJson,
  parseJsonSync,
  readBytesSync,
  readJsonFile,
  readJsonFileSync,
  readTextSync,
  realPath,
} from '../src/airlocks/script-io.ts';
import { ScriptIoError } from '../src/script-io-error.ts';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';

const IO_PATH = path.resolve(import.meta.dirname, '../src/airlocks/script-io.ts');
const MANIFEST_LABEL = 'package.json';
const NOT_UTF8: readonly number[] = [255, 254, 0, 65];
const WORD = 'packed';
const LOCKED_MODE = 0o000;
const OPEN_MODE = 0o700;
const ROOT_USER_ID = 0;

interface RunOptions {
  readonly cwd?: string;
}

interface ScriptIo {
  readonly readBytes: (file: string, label: string) => Promise<Result<Buffer, ScriptIoError>>;
  readonly readText: (file: string, label: string) => Promise<Result<string, ScriptIoError>>;
  readonly parseJSON: (text: string, label: string) => Promise<Result<unknown, ScriptIoError>>;
  readonly runCommand: (
    command: string,
    args: readonly string[],
    options: RunOptions,
  ) => Promise<Result<string, ScriptIoError>>;
}

type LoadedIo = Omit<ScriptIo, 'parseJSON'>;

function isLoadedIo(value: unknown): value is LoadedIo {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'readBytes') === 'function' &&
    typeof Reflect.get(value, 'readText') === 'function' &&
    typeof Reflect.get(value, 'parseJson') === 'function' &&
    typeof Reflect.get(value, 'runCommand') === 'function'
  );
}

async function loadIo(): Promise<ScriptIo> {
  const loaded: unknown = await import(pathToFileURL(IO_PATH).href);
  if (!isLoadedIo(loaded)) return unreachable(`${IO_PATH} does not export the four doors`);
  return {
    readBytes: loaded.readBytes,
    readText: loaded.readText,
    parseJSON: parseJson,
    runCommand: loaded.runCommand,
  };
}

function failureOf<A>(result: Result<A, ScriptIoError>): string {
  return result.kind === 'failure' ? `${result.error.name}: ${result.error.message}` : result.kind;
}

let root = '';

function expectListingCode(folder: string, code: string): void {
  const listed = listDirectory(folder);
  expect(listed.kind === 'failure' ? listed.error.code : listed.kind).toBe(code);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'script-io-'));
});
afterEach(() => {
  rs.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

describe('script io airlocks', () => {
  it('[SIO-01] readBytes returns the bytes of a file, not decoded text (valid)', async () => {
    const { readBytes } = await loadIo();
    const file = path.join(root, 'bytes.bin');
    writeFileSync(file, Uint8Array.from(NOT_UTF8));
    expect([...assertOk(await readBytes(file, 'tarball'))]).toEqual([...NOT_UTF8]);
  });

  it('[SIO-02] readText returns the text of a file (valid)', async () => {
    const { readText } = await loadIo();
    const file = path.join(root, 'tsconfig.json');
    writeFileSync(file, '{ "files": [] }\n');
    expect(assertOk(await readText(file, 'tsconfig.json'))).toBe('{ "files": [] }\n');
  });

  it('[SIO-03] a missing file fails with the label and the ENOENT code (invalid)', async () => {
    const { readBytes, readText } = await loadIo();
    const file = path.join(root, 'absent.json');
    expect(failureOf(await readText(file, MANIFEST_LABEL))).toBe(
      `ScriptIoError: ${MANIFEST_LABEL} cannot be read: ENOENT`,
    );
    expect(failureOf(await readBytes(file, MANIFEST_LABEL))).toBe(
      `ScriptIoError: ${MANIFEST_LABEL} cannot be read: ENOENT`,
    );
  });

  it('[SIO-04] a folder fails with the EISDIR code (exceptional)', async () => {
    const { readBytes, readText } = await loadIo();
    const folder = path.join(root, 'folder.json');
    mkdirSync(folder);
    expect(failureOf(await readText(folder, MANIFEST_LABEL))).toBe(
      `ScriptIoError: ${MANIFEST_LABEL} cannot be read: EISDIR`,
    );
    expect(failureOf(await readBytes(folder, MANIFEST_LABEL))).toBe(
      `ScriptIoError: ${MANIFEST_LABEL} cannot be read: EISDIR`,
    );
  });

  it('[SIO-05] parseJson returns the value of valid text (valid)', async () => {
    const { parseJSON } = await loadIo();
    expect(
      assertOk(await parseJSON('{"filename":"a.tgz","files":[{"path":"x"}]}', 'pack output')),
    ).toEqual({
      filename: 'a.tgz',
      files: [{ path: 'x' }],
    });
  });

  it('[SIO-06] text that is not JSON fails with the label and no parser text (invalid)', async () => {
    const { parseJSON } = await loadIo();
    expect(failureOf(await parseJSON('{ not json', 'packed package.json'))).toBe(
      'ScriptIoError: packed package.json is not valid JSON',
    );
  });

  it('[SIO-07] runCommand returns the stdout of a child process (valid)', async () => {
    const { runCommand } = await loadIo();
    const result = await runCommand(
      process.execPath,
      ['-e', `process.stdout.write(${JSON.stringify(WORD)})`],
      { cwd: root },
    );
    expect(assertOk(result)).toBe(WORD);
  });

  it('[SIO-08] a command that exits with a failure code gives its own message (invalid)', async () => {
    const { runCommand } = await loadIo();
    const result = await runCommand(process.execPath, ['-e', 'process.exit(3)'], { cwd: root });
    expect(failureOf(result)).toMatch(/^ScriptIoError: Command failed/);
  });

  it('[SIO-09] a command that does not exist gives a failure naming ENOENT (exceptional)', async () => {
    const { runCommand } = await loadIo();
    const result = await runCommand('better-effect-no-such-command', [], { cwd: root });
    expect(failureOf(result)).toMatch(/^ScriptIoError: .*ENOENT/);
  });

  it('[SIO-10] a failing command runs once and is not retried (exceptional)', async () => {
    const { runCommand } = await loadIo();
    const marker = path.join(root, 'runs.txt');
    const script = `require('node:fs').appendFileSync(${JSON.stringify(marker)}, 'x\\n'); process.exit(1)`;
    rs.useFakeTimers();
    const result = await runCommand(process.execPath, ['-e', script], { cwd: root });
    expect(result.kind).toBe('failure');
    expect(rs.getTimerCount()).toBe(0);
    expect(readFileSync(marker, 'utf8')).toBe('x\n');
  });

  it('[SIO-11] [regression] ScriptIoError carries its name and the given message (valid)', () => {
    const error = new ScriptIoError({ message: 'tsconfig.json is not valid JSON' });
    expect(error.name).toBe('ScriptIoError');
    expect(error.message).toBe('tsconfig.json is not valid JSON');
    expect(error).toBeInstanceOf(Error);
  });

  it('[ACL-70] listDirectory of a missing folder is empty, of a file is a failure with code ENOTDIR', () => {
    const file = path.join(root, 'file');
    writeFileSync(file, '');
    mkdirSync(path.join(root, 'a'));
    expect(assertOk(listDirectory(root)).toSorted()).toStrictEqual(['a', 'file']);
    expect(assertOk(listDirectory(path.join(root, 'nowhere')))).toStrictEqual([]);
    expect(assertOk(listDirectory(path.join(file, 'under')))).toStrictEqual([]);
    const listed = listDirectory(file);
    expect(
      listed.kind === 'failure' ? [listed.error.name, listed.error.code] : listed.kind,
    ).toStrictEqual(['ScriptIoError', 'ENOTDIR']);
  });

  it('[ACL-70] listDirectory of a link loop is a failure with code ELOOP', () => {
    const loop = path.join(root, 'loop');
    symlinkSync(loop, loop);
    const listed = listDirectory(loop);
    expect(listed.kind === 'failure' ? listed.error.code : listed.kind).toBe('ELOOP');
  });

  it.skipIf(process.getuid?.() === ROOT_USER_ID)(
    '[ACL-70] listDirectory below a folder without search permission is a failure with code EACCES',
    () => {
      const locked = path.join(root, 'locked');
      mkdirSync(path.join(locked, 'packages'), { recursive: true });
      chmodSync(locked, LOCKED_MODE);
      try {
        expectListingCode(path.join(locked, 'packages'), 'EACCES');
      } finally {
        chmodSync(locked, OPEN_MODE);
      }
    },
  );

  it('[ACL-71] readJsonFile keeps the label in both messages', async () => {
    const file = path.join(root, 'package.json');
    writeFileSync(file, '{ "name": "demo" }');
    expect(assertOk(await readJsonFile(file, MANIFEST_LABEL))).toStrictEqual({ name: 'demo' });
    expect(failureOf(await readJsonFile(path.join(root, 'absent.json'), MANIFEST_LABEL))).toBe(
      `ScriptIoError: ${MANIFEST_LABEL} cannot be read: ENOENT`,
    );
    writeFileSync(file, '{ "name": ');
    expect(failureOf(await readJsonFile(file, MANIFEST_LABEL))).toBe(
      `ScriptIoError: ${MANIFEST_LABEL} is not valid JSON`,
    );
  });

  it('[ACL-72] readJsonFileSync of invalid JSON is a failure, not a defect', () => {
    const file = path.join(root, 'broken.json');
    writeFileSync(file, '[1,');
    const broken = readJsonFileSync(file, 'broken.json');
    expect(broken.kind).toBe('failure');
    expect(broken.kind === 'failure' ? broken.error.message : '').toBe(
      'broken.json is not valid JSON',
    );
    const folder = readJsonFileSync(root, 'root');
    expect(folder.kind === 'failure' ? folder.error.code : folder.kind).toBe('EISDIR');
    writeFileSync(file, '[1,2]');
    expect(assertOk(readJsonFileSync(file, 'broken.json'))).toStrictEqual([1, 2]);
  });

  it('[ACL-76] the sync readers return the same values and the same failures as the async ones', () => {
    const file = path.join(root, 'bytes.bin');
    writeFileSync(file, Uint8Array.from(NOT_UTF8));
    expect([...assertOk(readBytesSync(file, 'tarball'))]).toEqual([...NOT_UTF8]);
    writeFileSync(file, 'text');
    expect(assertOk(readTextSync(file, 'note'))).toBe('text');
    const missing = readTextSync(path.join(root, 'absent'), 'note');
    expect(missing.kind === 'failure' ? missing.error.message : missing.kind).toBe(
      'note cannot be read: ENOENT',
    );
    const invalid = parseJsonSync('{', 'note');
    expect(invalid.kind === 'failure' ? invalid.error.message : invalid.kind).toBe(
      'note is not valid JSON',
    );
    expect(assertOk(parseJsonSync('{"a":1}', 'note'))).toStrictEqual({ a: 1 });
  });

  it('[ACL-77] a file and a dangling link are directory entries, a missing path is not, a link loop fails', () => {
    const file = path.join(root, 'file');
    writeFileSync(file, '');
    const dangling = path.join(root, 'dangling');
    symlinkSync(path.join(root, 'nowhere'), dangling);
    const loop = path.join(root, 'loop');
    symlinkSync(loop, loop);
    expect(assertOk(hasDirectoryEntry(file))).toBe(true);
    expect(assertOk(hasDirectoryEntry(dangling))).toBe(true);
    expect(assertOk(hasDirectoryEntry(path.join(root, 'nowhere')))).toBe(false);
    expect(assertOk(hasDirectoryEntry(path.join(file, 'package.json')))).toBe(false);
    const looped = hasDirectoryEntry(path.join(loop, 'package.json'));
    expect(looped.kind === 'failure' ? looped.error.message : looped.kind).toContain('ELOOP');
  });

  it('[ACL-78] realPath resolves a link and fails for a missing path with the system message', () => {
    const target = path.join(root, 'a.txt');
    writeFileSync(target, '');
    symlinkSync(target, path.join(root, 'to-a'));
    expect(assertOk(realPath(path.join(root, 'to-a')))).toBe(realpathSync(target));
    const missing = realPath(path.join(root, 'absent'));
    expect(missing.kind === 'failure' ? missing.error.message : missing.kind).toContain('ENOENT');
  });

  it('[ACL-79] a ScriptIoError carries the code it is given and has none by default', () => {
    expect(new ScriptIoError({ message: 'x', code: 'EACCES' }).code).toBe('EACCES');
    expect(new ScriptIoError({ message: 'x' }).code).toBeUndefined();
  });
});
