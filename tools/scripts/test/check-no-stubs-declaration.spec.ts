import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from '@rstest/core';
import {
  cleanRoots,
  makeTree,
  readRepoJSON,
} from '@better-effect/tools-test-support/no-stubs-fixtures';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const BASE = path.join(REPO_ROOT, 'tsconfig.base.json');
const KERNEL_SOURCE = path.join(REPO_ROOT, 'packages/kernel/src/index.ts');
const REMOVED_DECLARATION = path.join(REPO_ROOT, 'tools/scripts/not-implemented.d.ts');
const TSC_PATH = path.join(REPO_ROOT, 'node_modules/typescript/lib/tsc.js');
const COMPILE_TIMEOUT_MS = 120_000;
const KERNEL_IMPORT = "import { notImplemented } from '@better-effect/kernel';";

afterEach(cleanRoots);

interface Compiled {
  readonly status: number | null;
  readonly byFile: ReadonlyMap<string, readonly string[]>;
  readonly global: readonly string[];
}

const MISSING_FILE = 'missing.ts';
const IMPORTING_FILE = 'importing.ts';
const MISSING_SOURCE = 'export function missing(): string {\n  return notImplemented();\n}\n';
const IMPORTING_SOURCE = [
  KERNEL_IMPORT,
  '',
  'export function plain(): string {',
  '  return notImplemented();',
  '}',
  '',
  'export const load: (id: string) => Promise<string> = notImplemented;',
  '',
].join('\n');

function compileStubFiles(sources: Readonly<Record<string, string>>): Compiled {
  const config = {
    extends: BASE,
    compilerOptions: {
      noEmit: true,
      composite: false,
      incremental: false,
      declaration: false,
      emitDeclarationOnly: false,
      isolatedDeclarations: false,
      paths: { '@better-effect/kernel': [KERNEL_SOURCE] },
    },
    include: ['src/**/*.ts'],
  };
  const root = makeTree({
    'package.json': JSON.stringify({ type: 'module' }),
    'tsconfig.json': JSON.stringify(config),
    ...Object.fromEntries(Object.entries(sources).map(([name, text]) => [`src/${name}`, text])),
  });
  const child = spawnSync(process.execPath, [TSC_PATH, '-p', root, '--pretty', 'false'], {
    encoding: 'utf8',
    timeout: COMPILE_TIMEOUT_MS,
  });
  const byFile = new Map<string, string[]>();
  const global: string[] = [];
  for (const match of child.stdout.matchAll(/^(?:(.+?)\(\d+,\d+\): )?error (TS\d+):/gm)) {
    const code = match[2] ?? '';
    const file = match[1] === undefined ? undefined : path.basename(match[1]);
    if (file === undefined) global.push(code);
    else byFile.set(file, [...(byFile.get(file) ?? []), code]);
  }
  return { status: child.status, byFile, global };
}

const configOptionCodes = (codes: readonly string[]): readonly string[] =>
  codes.filter((code) => /^TS[56]\d{3}$/.test(code));

describe('tools/check-no-stubs declaration', () => {
  let compiled: Compiled = { status: null, byFile: new Map(), global: [] };

  beforeAll(() => {
    compiled = compileStubFiles({
      [MISSING_FILE]: MISSING_SOURCE,
      [IMPORTING_FILE]: IMPORTING_SOURCE,
    });
  }, COMPILE_TIMEOUT_MS);

  it('[NS-01] the global declaration file is gone and the base config lists no files', () => {
    expect(existsSync(REMOVED_DECLARATION)).toBe(false);
    expect(readRepoJSON(REPO_ROOT, 'tsconfig.base.json')['files']).toBeUndefined();
  });

  it('[NS-02] a source that uses notImplemented without importing it does not compile', () => {
    expect(configOptionCodes(compiled.global)).toStrictEqual([]);
    expect(compiled.status).toBe(2);
    expect(compiled.byFile.get(MISSING_FILE)).toStrictEqual(['TS2304']);
  });

  it('[NS-03] [regression] a source that imports notImplemented from the kernel compiles in both placeholder forms', () => {
    expect(configOptionCodes(compiled.global)).toStrictEqual([]);
    expect(compiled.byFile.get(IMPORTING_FILE)).toBeUndefined();
    expect([...compiled.byFile.keys()]).toStrictEqual([MISSING_FILE]);
  });
});
