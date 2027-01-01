import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import { run } from '../src/run.ts';
import { classifyingAirlock } from './support/classifying-airlock.ts';
import {
  parseJsonObject,
  pathExists,
  readJson,
  readText,
  typescriptFilesUnder,
} from './support/files.ts';
import { runNode } from './support/node-child.ts';
import { throwNow } from './support/ops.ts';
import { COMPILE_TIMEOUT_MS, compileFixture, compileScratch } from './support/scratch-compile.ts';
import type { ScratchProject } from './support/scratch-compile.ts';
import { thrownBy } from './support/thrown-by.ts';

const KERNEL_DIR = fileURLToPath(new URL('..', import.meta.url));
const REPOSITORY_DIR = join(KERNEL_DIR, '..', '..');
const SCRATCH_ROOT = join(KERNEL_DIR, 'node_modules');
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: SCRATCH_ROOT,
  typetestConfigPath: join(REPOSITORY_DIR, 'packages', 'core', 'test', 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};
const SHORT_TIMEOUT_MS = 300;
const made: string[] = [];

function scratchDirs(): string[] {
  return readdirSync(SCRATCH_ROOT).filter((name) => name.startsWith('.work-'));
}

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'support-entry-'));
  made.push(dir);
  return dir;
}

describe('kernel/support-entry-helpers', () => {
  afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('[new] runNode returns the status and the output of a child that exits cleanly', () => {
    const child = runNode(['-e', 'process.stdout.write("hello")']);
    expect(child).toStrictEqual({ status: 0, stdout: 'hello', stderr: '' });
  });

  it('[new] runNode returns a non-zero status and the error output of a failing child', () => {
    const child = runNode(['-e', 'process.stderr.write("bad"); process.exit(3)']);
    expect(child.status).toBe(3);
    expect(child.stderr).toBe('bad');
    expect(child.stdout).toBe('');
  });

  it('[new] runNode adds the given variables to the inherited environment', () => {
    const child = runNode(
      ['-e', 'process.stdout.write(`${process.env.SUPPORT_ENTRY}:${typeof process.env.PATH}`)'],
      {
        env: { SUPPORT_ENTRY: 'on' },
      },
    );
    expect(child.stdout).toBe('on:string');
  });

  it('[new] runNode reports a null status when the child outlives the timeout', () => {
    const child = runNode(['-e', 'setTimeout(() => {}, 60000)'], { timeoutMs: SHORT_TIMEOUT_MS });
    expect(child.status).toBeNull();
    expect(child.stdout).toBe('');
  });

  it(
    '[new] compileScratch reports status 0 and no code for a source that type-checks',
    () => {
      expect(compileScratch(SCRATCH_PROJECT, 'export const value: number = 1;\n')).toStrictEqual({
        status: 0,
        codes: [],
      });
      expect(scratchDirs()).toStrictEqual([]);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] compileScratch lists the error codes of a source that does not type-check and removes its scratch folder',
    () => {
      const compiled = compileScratch(SCRATCH_PROJECT, "export const value: number = 'text';\n");
      expect(compiled.status).not.toBe(0);
      expect(compiled.codes).toStrictEqual(['TS2322']);
      expect(scratchDirs()).toStrictEqual([]);
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[new] compileScratch rejects an unreadable config and still removes its scratch folder', async () => {
    const missing = { ...SCRATCH_PROJECT, typetestConfigPath: join(tempDir(), 'none.json') };
    const thrown = await thrownBy(() => compileScratch(missing, 'export {};\n'));
    expect(thrown).toHaveProperty('code', 'ENOENT');
    expect(scratchDirs()).toStrictEqual([]);
  });

  it(
    '[new] compileFixture returns the whole compiler outcome of a named fixture with an extra file',
    () => {
      const compiled = compileFixture(SCRATCH_PROJECT, {
        fileName: 'named.ts',
        source: "import { label } from './label.ts';\nexport const value: number = label;\n",
        extraFiles: { 'label.ts': "export const label = 'text';\n" },
      });
      expect(compiled.status).not.toBe(0);
      expect(compiled.codes).toStrictEqual(['TS2322']);
      expect(compiled.stdout).toContain('named.ts(2,');
      expect(compiled.stderr).toBe('');
      expect(compiled).not.toHaveProperty('spawnError');
      expect(compiled).not.toHaveProperty('signal');
      expect(scratchDirs()).toStrictEqual([]);
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[new] runNode names the signal and the spawn error of a child that its timeout kills', () => {
    const child = runNode(['-e', 'setTimeout(() => {}, 60000)'], { timeoutMs: SHORT_TIMEOUT_MS });
    expect(child.signal).toBe('SIGTERM');
    expect(child.spawnError).toHaveProperty('code', 'ETIMEDOUT');
  });

  it('[new] readText and readJson read a file of the repository', () => {
    const manifest = join(KERNEL_DIR, 'package.json');
    expect(readText(manifest)).toContain('"@better-effect/kernel"');
    expect(readJson(manifest)['name']).toBe('@better-effect/kernel');
  });

  it('[new] readText rejects a file that does not exist', async () => {
    const thrown = await thrownBy(() => readText(join(tempDir(), 'none.txt')));
    expect(thrown).toHaveProperty('code', 'ENOENT');
  });

  it('[new] parseJsonObject rejects text that is not JSON and JSON that is not an object', async () => {
    expect(parseJsonObject('{"a":1}')).toStrictEqual({ a: 1 });
    expect(await thrownBy(() => parseJsonObject('{'))).toBeInstanceOf(SyntaxError);
    expect(await thrownBy(() => parseJsonObject('[1]'))).toBeInstanceOf(TypeError);
    expect(await thrownBy(() => parseJsonObject('null'))).toBeInstanceOf(TypeError);
  });

  it('[new] pathExists tells a present path from a missing one', () => {
    expect(pathExists(KERNEL_DIR)).toBe(true);
    expect(pathExists(join(tempDir(), 'none'))).toBe(false);
  });

  it('[new] typescriptFilesUnder lists the .ts files of nested folders and skips other files', () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'inner'));
    writeFileSync(join(dir, 'a.ts'), '');
    writeFileSync(join(dir, 'a.json'), '');
    writeFileSync(join(dir, 'inner', 'b.ts'), '');
    expect(typescriptFilesUnder(dir).toSorted()).toStrictEqual([
      join(dir, 'a.ts'),
      join(dir, 'inner', 'b.ts'),
    ]);
  });

  it('[new] typescriptFilesUnder returns nothing for an empty folder and rejects a missing one', async () => {
    const dir = tempDir();
    expect(typescriptFilesUnder(dir)).toStrictEqual([]);
    expect(await thrownBy(() => typescriptFilesUnder(join(dir, 'none')))).toHaveProperty(
      'code',
      'ENOENT',
    );
  });

  it('[new] classifyingAirlock returns the value of a call that does not throw', async () => {
    expect(await run(classifyingAirlock(String)(() => 5))).toStrictEqual({ kind: 'ok', value: 5 });
  });

  it('[new] classifyingAirlock gives the thrown value to the classifier and returns its result as the failure', async () => {
    const thrown = { code: 1 };
    const outcome = await run(
      classifyingAirlock((value) => ({ wrapped: value }))(() => throwNow(thrown)),
    );
    expect(outcome).toStrictEqual({ kind: 'failure', error: { wrapped: thrown } });
  });

  it('[new] classifyingAirlock passes the run signal to the call and turns a throwing classifier into a defect', async () => {
    const seen: unknown[] = [];
    const classifier = { code: 2 };
    const outcome = await run(
      classifyingAirlock((): never => throwNow(classifier))((signal) => {
        seen.push(signal.aborted);
        return throwNow(undefined);
      }),
    );
    expect(seen).toStrictEqual([false]);
    expect(outcome).toStrictEqual({ kind: 'defect', defect: classifier });
  });
});
