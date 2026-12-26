import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { panic, run } from '@better-effect/kernel';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { valueOf } from '@better-effect/tools-test-support/results';
import {
  EXIT_DIAGNOSTICS,
  EXIT_ENVIRONMENT,
  EXIT_OK,
  GATE_PARTS,
  NODE_SETUP,
  WORKERS_SETUP,
  main,
  setupOf,
} from '../../../packages/tools/api-spec-types/src/index.ts';
import type { GateParts } from '../../../packages/tools/api-spec-types/src/index.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SPECS = path.join(ROOT, 'docs/specs/api-sources');
const CASE_TIMEOUT_MS = 120_000;

interface Output {
  readonly code: number;
  readonly text: string;
}

const tempDirs: string[] = [];
const capture = useConsoleCapture();

function writeFixture(files: Readonly<Record<string, string>>): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'api-spec-types-'));
  tempDirs.push(folder);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(path.join(folder, name), text);
  }
  return folder;
}

async function gate(folder: string, parts?: GateParts): Promise<Output> {
  capture.lines.splice(0);
  const op =
    parts === undefined ? main(['--specs', folder], ROOT) : main(['--specs', folder], ROOT, parts);
  const code = valueOf(await run(op));
  return { code, text: capture.lines.join('\n') };
}

function reported(text: string, file: string, line: number, code: number): void {
  expect(text).toContain(`${file}:${String(line)}:`);
  expect(text).toContain(`TS${String(code)}`);
}

function counted(text: string, diagnostics: number, files: number): void {
  expect(text).toContain(
    `api-spec-types: ${String(diagnostics)} diagnostics in ${String(files)} files`,
  );
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('api spec types', { timeout: CASE_TIMEOUT_MS }, () => {
  it('[APT-01] a type test that no longer fits its declaration fails with exit code 1 and names the file, the line and the code (invalid)', async () => {
    const folder = writeFixture({
      'mismatch.typetest.ts': "export const broken: number = 'text';\n",
    });
    const result = await gate(folder);
    expect(result.code).toBe(EXIT_DIAGNOSTICS);
    reported(result.text, 'mismatch.typetest.ts', 1, 2322);
    counted(result.text, 1, 1);
  });

  it('[APT-02] an unused @ts-expect-error fails with TS2578 (invalid)', async () => {
    const folder = writeFixture({
      'unused.typetest.ts': '// @ts-expect-error\nexport const value = 1;\n',
    });
    const result = await gate(folder);
    expect(result.code).toBe(EXIT_DIAGNOSTICS);
    reported(result.text, 'unused.typetest.ts', 1, 2578);
    counted(result.text, 1, 1);
  });

  it('[APT-03] a folder without a mistake exits 0 and prints the number of files (valid)', async () => {
    const folder = writeFixture({ 'clean.ts': 'export const value = 1;\n' });
    const result = await gate(folder);
    expect(result.code).toBe(EXIT_OK);
    expect(result.text).toBe('api-spec-types: 0 diagnostics in 1 files');
  });

  it('[APT-04] an empty folder and a missing folder exit 2 with a message (exceptional)', async () => {
    const empty = writeFixture({});
    const emptyResult = await gate(empty);
    expect(emptyResult.code).toBe(EXIT_ENVIRONMENT);
    expect(emptyResult.text).toContain(`no TypeScript file in ${empty}`);

    const missing = path.join(empty, 'absent');
    const missingResult = await gate(missing);
    expect(missingResult.code).toBe(EXIT_ENVIRONMENT);
    expect(missingResult.text).toContain(`cannot read ${missing}`);
  });

  it('[APT-05] a compiler that throws, and a global types package that does not resolve, exit 2 with a message (exceptional)', async () => {
    const folder = writeFixture({ 'clean.ts': 'export const value = 1;\n' });
    const thrown = await gate(folder, {
      ...GATE_PARTS,
      createProgram: () => panic(new Error('no compiler')),
    });
    expect(thrown.code).toBe(EXIT_ENVIRONMENT);
    expect(thrown.text).toContain('the compiler failed: no compiler');

    const absent = await gate(folder, {
      ...GATE_PARTS,
      setupOf: () => ({ ...NODE_SETUP, globalTypes: 'absent-types' }),
    });
    expect(absent.code).toBe(EXIT_ENVIRONMENT);
    expect(absent.text).toContain('the types package absent-types does not resolve');
  });

  it('[APT-06] a mistake inside a .d.ts file of the folder is reported (invalid)', async () => {
    const folder = writeFixture({
      'bad.d.ts':
        'export declare const count: number;\nexport declare const broken: typeof count.missing;\n',
    });
    const result = await gate(folder);
    expect(result.code).toBe(EXIT_DIAGNOSTICS);
    reported(result.text, 'bad.d.ts', 2, 2339);
    counted(result.text, 1, 1);
  });

  it('[APT-07] an import of zod/mini resolves from the package, and an import of an unknown package is TS2307 (valid, invalid)', async () => {
    const resolved = writeFixture({
      'zod-mini.ts': "import { z } from 'zod/mini';\nexport const schema: typeof z = z;\n",
    });
    const clean = await gate(resolved);
    expect(clean.code).toBe(EXIT_OK);
    expect(clean.text).toBe('api-spec-types: 0 diagnostics in 1 files');

    const unknown = writeFixture({
      'unknown.ts':
        "import { missing } from 'absent-package-for-the-gate';\nexport const value = missing;\n",
    });
    const broken = await gate(unknown);
    expect(broken.code).toBe(EXIT_DIAGNOSTICS);
    reported(broken.text, 'unknown.ts', 1, 2307);
    counted(broken.text, 1, 1);
  });

  it('[APT-08] @better-effect/core resolves to core.d.ts of the folder (valid)', async () => {
    const folder = writeFixture({
      'core.d.ts': "export declare const marker: 'from-spec';\n",
      'use.ts':
        "import { marker } from '@better-effect/core';\nexport const seen: 'from-spec' = marker;\n",
    });
    const result = await gate(folder);
    expect(result.code).toBe(EXIT_OK);
    expect(result.text).toBe('api-spec-types: 0 diagnostics in 2 files');
  });

  it('[APT-09] a recipe-workers file sees KVNamespace and no document; another file sees document and no KVNamespace (valid, invalid)', async () => {
    const workersStore = writeFixture({
      'recipe-workers.store.ts': 'export const store: KVNamespace | undefined = undefined;\n',
    });
    const store = await gate(workersStore);
    expect(store.code).toBe(EXIT_OK);
    expect(store.text).toBe('api-spec-types: 0 diagnostics in 1 files');

    const workersPage = writeFixture({
      'recipe-workers.page.ts': 'export const page = document;\n',
    });
    const pageOnWorkers = await gate(workersPage);
    expect(pageOnWorkers.code).toBe(EXIT_DIAGNOSTICS);
    reported(pageOnWorkers.text, 'recipe-workers.page.ts', 1, 2304);

    const nodePage = writeFixture({ 'page.ts': 'export const page = document;\n' });
    const page = await gate(nodePage);
    expect(page.code).toBe(EXIT_OK);
    expect(page.text).toBe('api-spec-types: 0 diagnostics in 1 files');

    const nodeStore = writeFixture({
      'store.ts': 'export const store: KVNamespace | undefined = undefined;\n',
    });
    const namespace = await gate(nodeStore);
    expect(namespace.code).toBe(EXIT_DIAGNOSTICS);
    reported(namespace.text, 'store.ts', 1, 2304);
  });

  it('[APT-10] for the TypeScript files of the real docs/specs/api-sources, setupOf gives WORKERS_SETUP for each recipe-workers file and NODE_SETUP for every other file, and both groups hold a file (valid)', () => {
    const names = readdirSync(SPECS, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => entry.name);
    const workers = names.filter((name) => name.startsWith('recipe-workers.'));
    const node = names.filter((name) => !name.startsWith('recipe-workers.'));
    expect(workers.length).toBeGreaterThan(0);
    expect(node.length).toBeGreaterThan(0);
    for (const name of workers) {
      expect(setupOf(name)).toBe(WORKERS_SETUP);
    }
    for (const name of node) {
      expect(setupOf(name)).toBe(NODE_SETUP);
    }
  });

  it('[APT-14] a found file that is not in its program exits 2 and names the file (exceptional)', async () => {
    const folder = writeFixture({
      'kept.ts': 'export const kept = 1;\n',
      'left-out.ts': 'export const left = 1;\n',
    });
    const result = await gate(folder, {
      ...GATE_PARTS,
      createProgram: (options) =>
        ts.createProgram({
          ...options,
          rootNames: options.rootNames.filter((name) => !name.endsWith('left-out.ts')),
        }),
    });
    expect(result.code).toBe(EXIT_ENVIRONMENT);
    expect(result.text).toContain('left-out.ts is not in its program');
  });
});
