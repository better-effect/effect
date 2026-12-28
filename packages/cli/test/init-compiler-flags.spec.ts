import { ok } from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { readCompilerFlags } from '../src/init/compiler-flags.ts';
import type { CompilerFlagsRead } from '../src/init/compiler-flags.ts';
import { cleanupProjects, makeProject } from './support/project.ts';

const SOURCE = { 'src/a.ts': 'export const a = 1;\n' };
const TSCONFIG = 'tsconfig.json';
const BASE = 'base.json';

const config = (compilerOptions: Readonly<Record<string, unknown>>, extra = {}): string =>
  JSON.stringify({ compilerOptions, include: ['src'], ...extra });

const flagsOf = (read: CompilerFlagsRead): Readonly<Record<string, boolean | undefined>> =>
  read.kind === 'found' ? read.flags : {};

afterAll(cleanupProjects);

describe('[init-compiler-flags] the effective compiler flags of a project folder', () => {
  it('[IF-1] strict true gives strictNullChecks on', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const read = readCompilerFlags(dir);
    expect(read.kind).toBe('found');
    expect(flagsOf(read)['strictNullChecks']).toBe(true);
  });

  it('[IF-2] strict true with an explicit strictNullChecks false gives it off', async () => {
    const dir = await makeProject({
      ...SOURCE,
      [TSCONFIG]: config({ strict: true, strictNullChecks: false }),
    });
    expect(flagsOf(readCompilerFlags(dir))['strictNullChecks']).toBe(false);
  });

  it('[IF-3] a flag set only in the extended base file is used', async () => {
    const dir = await makeProject({
      ...SOURCE,
      [BASE]: config({ strict: true }),
      [TSCONFIG]: config({}, { extends: `./${BASE}` }),
    });
    expect(flagsOf(readCompilerFlags(dir))['strictNullChecks']).toBe(true);
  });

  it('[IF-4] the child value overrides the base value', async () => {
    const dir = await makeProject({
      ...SOURCE,
      [BASE]: config({ strictNullChecks: true }),
      [TSCONFIG]: config({ strictNullChecks: false }, { extends: `./${BASE}` }),
    });
    expect(flagsOf(readCompilerFlags(dir))['strictNullChecks']).toBe(false);
  });

  it('[IF-5] a folder with no tsconfig gives missing', async () => {
    const dir = await makeProject(SOURCE);
    await rm(join(dir, TSCONFIG));
    expect(readCompilerFlags(dir)).toStrictEqual({ kind: 'missing' });
  });

  it('[IF-6] a tsconfig with invalid JSON gives unreadable with a message and does not throw', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: '{ "compilerOptions": ' });
    const read = readCompilerFlags(dir);
    expect(read.kind).toBe('unreadable');
    ok(read.kind === 'unreadable');
    expect(read.message).not.toBe('');
    expect(read.file).toBe(join(dir, TSCONFIG));
  });

  it('[IF-7] an extends that cannot be resolved gives unreadable', async () => {
    const dir = await makeProject({
      ...SOURCE,
      [TSCONFIG]: config({ strict: true }, { extends: './nowhere.json' }),
    });
    expect(readCompilerFlags(dir).kind).toBe('unreadable');
  });

  it('[IF-8] isolatedDeclarations is read and defaults to off', async () => {
    const plain = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    expect(flagsOf(readCompilerFlags(plain))['isolatedDeclarations']).toBe(false);
    const isolated = await makeProject({
      ...SOURCE,
      [TSCONFIG]: config({ strict: true, isolatedDeclarations: true, declaration: true }),
    });
    expect(flagsOf(readCompilerFlags(isolated))['isolatedDeclarations']).toBe(true);
  });

  it('[IF-9] a tsconfig in a parent folder is ignored', async () => {
    const parent = await makeProject({
      [TSCONFIG]: config({ strict: true }),
      'sub/src/a.ts': 'export const a = 1;\n',
    });
    expect(readCompilerFlags(join(parent, 'sub'))).toStrictEqual({ kind: 'missing' });
  });

  it('[IF-10] a project with no strict flag gives strictNullChecks off, not unset', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ target: 'es2023' }) });
    expect(flagsOf(readCompilerFlags(dir))['strictNullChecks']).toBe(false);
  });

  it('[IF-11] the found state names the tsconfig file that was read', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const read = readCompilerFlags(dir);
    expect(read.kind === 'found' ? read.file : '').toBe(join(dir, TSCONFIG));
  });

  it('[IF-12] reading the same folder twice gives the same result', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    expect(readCompilerFlags(dir)).toStrictEqual(readCompilerFlags(dir));
  });
});
