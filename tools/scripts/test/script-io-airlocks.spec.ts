import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { ScriptIoError } from '../script-io-error.ts';
import { valueOf } from './support/api-map-results.ts';

const IO_PATH = path.resolve(import.meta.dirname, '../airlocks/script-io.ts');
const MANIFEST_LABEL = 'package.json';
const NOT_UTF8: readonly number[] = [255, 254, 0, 65];
const WORD = 'packed';

interface RunOptions {
  readonly cwd?: string;
}

interface ScriptIo {
  readonly readBytes: (file: string, label: string) => Promise<Result<Buffer, ScriptIoError>>;
  readonly readText: (file: string, label: string) => Promise<Result<string, ScriptIoError>>;
  readonly parseJson: (text: string, label: string) => Promise<Result<unknown, ScriptIoError>>;
  readonly runCommand: (
    command: string,
    args: readonly string[],
    options: RunOptions,
  ) => Promise<Result<string, ScriptIoError>>;
}

function isScriptIo(value: unknown): value is ScriptIo {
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
  return isScriptIo(loaded) ? loaded : unreachable(`${IO_PATH} does not export the four doors`);
}

function failureOf<A>(result: Result<A, ScriptIoError>): string {
  return result.kind === 'failure' ? `${result.error.name}: ${result.error.message}` : result.kind;
}

let root = '';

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
    expect([...valueOf(await readBytes(file, 'tarball'))]).toStrictEqual([...NOT_UTF8]);
  });

  it('[SIO-02] readText returns the text of a file (valid)', async () => {
    const { readText } = await loadIo();
    const file = path.join(root, 'tsconfig.json');
    writeFileSync(file, '{ "files": [] }\n');
    expect(valueOf(await readText(file, 'tsconfig.json'))).toBe('{ "files": [] }\n');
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
    const { parseJson } = await loadIo();
    expect(
      valueOf(await parseJson('{"filename":"a.tgz","files":[{"path":"x"}]}', 'pack output')),
    ).toStrictEqual({
      filename: 'a.tgz',
      files: [{ path: 'x' }],
    });
  });

  it('[SIO-06] text that is not JSON fails with the label and no parser text (invalid)', async () => {
    const { parseJson } = await loadIo();
    expect(failureOf(await parseJson('{ not json', 'packed package.json'))).toBe(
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
    expect(valueOf(result)).toBe(WORD);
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
});
