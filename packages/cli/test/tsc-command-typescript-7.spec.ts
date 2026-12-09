import { createRequire } from 'node:module';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { tscCommand } from '../src/repair.ts';
import { cleanupProjects, makeProject } from './support/project.ts';

const OWN_ENTRY = join('node_modules', 'typescript', 'bin', 'tsc');
const CLI_ENTRY: string = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const manifest = (fields: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({
    name: 'typescript',
    version: '7.0.2',
    type: 'module',
    bin: { tsc: './bin/tsc' },
    ...fields,
  });

const projectWith = async (fields: Readonly<Record<string, unknown>>): Promise<string> =>
  makeProject({
    'package.json': '{"type":"module"}',
    'node_modules/typescript/package.json': manifest(fields),
    [OWN_ENTRY]: '',
  });

const ownEntry = async (dir: string): Promise<string> => join(await realpath(dir), OWN_ENTRY);

afterEach(async () => {
  await cleanupProjects();
});

describe('tscCommand reads the compiler of the project', () => {
  it('[TC-1] a TypeScript 7 style package without a bin/tsc export gives its own entry', async () => {
    const dir = await projectWith({
      exports: { '.': './lib/version.cjs', './package.json': './package.json' },
    });
    const found = await tscCommand(dir);
    expect(found).toStrictEqual({ command: process.execPath, args: [await ownEntry(dir)] });
  });

  it('[TC-2] [regression] a package that also exports bin/tsc gives its own entry', async () => {
    const dir = await projectWith({
      exports: {
        '.': './lib/version.cjs',
        './bin/tsc': './bin/tsc',
        './package.json': './package.json',
      },
    });
    const found = await tscCommand(dir);
    expect(found).toStrictEqual({ command: process.execPath, args: [await ownEntry(dir)] });
  });

  it('[TC-4] [regression] a package that exports neither bin/tsc nor package.json gives the entry of the cli and does not throw', async () => {
    const dir = await projectWith({ exports: { '.': './lib/version.cjs' } });
    const found = await tscCommand(dir);
    expect(found).toStrictEqual({ command: process.execPath, args: [CLI_ENTRY] });
  });
});
