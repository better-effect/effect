import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@rstest/core';

const TEST_DIR = fileURLToPath(new URL('..', import.meta.url));

const TSC_PATH = join(TEST_DIR, '..', '..', '..', 'node_modules', 'typescript', 'lib', 'tsc.js');

const SCRATCH_ROOT = join(TEST_DIR, '..', 'node_modules');

export const COMPILE_TIMEOUT_MS = 120_000;

export interface Diagnostic {
  readonly file: string;
  readonly line: number;
  readonly code: string;
  readonly message: string;
}

export interface Compiled {
  readonly status: number | null;
  readonly stderr: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly unlocated: readonly string[];
}

function parseLocated(text: string): Diagnostic | undefined {
  const match = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(text);
  if (match === null) return undefined;
  const [, file = '', line = '', code = '', message = ''] = match;
  return { file, line: Number(line), code, message };
}

function parseOutput(output: string): Pick<Compiled, 'diagnostics' | 'unlocated'> {
  const diagnostics: Diagnostic[] = [];
  const unlocated: string[] = [];
  let open = false;
  for (const text of output.split('\n').filter((line) => line.trim() !== '')) {
    const located = parseLocated(text);
    const previous = diagnostics.at(-1);
    if (located !== undefined) {
      diagnostics.push(located);
      open = true;
    } else if (open && previous !== undefined && /^\s/.test(text)) {
      diagnostics[diagnostics.length - 1] = {
        ...previous,
        message: `${previous.message}\n${text}`,
      };
    } else {
      unlocated.push(text);
      open = false;
    }
  }
  return { diagnostics, unlocated };
}

function compileScratch(
  name: string,
  source: string,
  extraFiles: Readonly<Record<string, string>> = {},
): Compiled {
  const dir = mkdtempSync(join(SCRATCH_ROOT, '.work-'));
  try {
    for (const [file, text] of Object.entries({ ...extraFiles, [name]: source })) {
      writeFileSync(join(dir, file), text);
    }
    const config = {
      extends: '../../../../tsconfig.base.json',
      compilerOptions: {
        noEmit: true,
        emitDeclarationOnly: false,
        composite: false,
        incremental: false,
        declaration: false,
        isolatedDeclarations: false,
        rewriteRelativeImportExtensions: false,
        types: ['node'],
      },
      include: [name],
    };
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify(config));
    const child = spawnSync(
      process.execPath,
      [TSC_PATH, '-p', 'tsconfig.json', '--pretty', 'false'],
      {
        cwd: dir,
        encoding: 'utf8',
        timeout: COMPILE_TIMEOUT_MS,
      },
    );
    return { status: child.status, stderr: child.stderr, ...parseOutput(child.stdout) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const compiles = new Map<string, Compiled>();

export function compileOnce(name: string, source: string): Compiled {
  const compiled = compiles.get(name) ?? compileScratch(name, source);
  compiles.set(name, compiled);
  return compiled;
}

export function expectClean(compiled: Compiled): void {
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.unlocated).toEqual([]);
  expect(compiled.stderr).toBe('');
  expect(compiled.status).toBe(0);
}
