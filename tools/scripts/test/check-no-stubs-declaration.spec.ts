import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanRoots, makeTree, readRepoJson, REPO_ROOT } from './support/no-stubs-fixtures.ts';

const BASE = path.join(REPO_ROOT, 'tsconfig.base.json');
const KERNEL_SOURCE = path.join(REPO_ROOT, 'packages/kernel/src/index.ts');
const REMOVED_DECLARATION = path.join(REPO_ROOT, 'tools/scripts/not-implemented.d.ts');
const TSC_PATH = path.join(REPO_ROOT, 'node_modules/typescript/lib/tsc.js');
const COMPILE_TIMEOUT_MS = 120_000;
const KERNEL_IMPORT = "import { notImplemented } from '@better-effect/kernel';";

afterEach(cleanRoots);

interface Compiled {
  readonly status: number | null;
  readonly codes: readonly string[];
}

function compileStubFile(source: string): Compiled {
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
    'src/stub.ts': source,
  });
  const child = spawnSync(process.execPath, [TSC_PATH, '-p', root, '--pretty', 'false'], {
    encoding: 'utf8',
    timeout: COMPILE_TIMEOUT_MS,
  });
  const codes = Array.from(child.stdout.matchAll(/error (TS\d+):/g), (match) => match[1] ?? '');
  return { status: child.status, codes };
}

const configOptionCodes = (codes: readonly string[]): readonly string[] =>
  codes.filter((code) => /^TS[56]\d{3}$/.test(code));

describe('tools/check-no-stubs declaration', () => {
  it('[NS-01] the global declaration file is gone and the base config lists no files', () => {
    expect(existsSync(REMOVED_DECLARATION)).toBe(false);
    expect(readRepoJson('tsconfig.base.json')['files']).toBeUndefined();
  });

  it(
    '[NS-02] a source that uses notImplemented without importing it does not compile',
    () => {
      const compiled = compileStubFile(
        'export function missing(): string {\n  return notImplemented();\n}\n',
      );
      expect(configOptionCodes(compiled.codes)).toStrictEqual([]);
      expect(compiled).toStrictEqual({ status: 2, codes: ['TS2304'] });
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[NS-03] [regression] a source that imports notImplemented from the kernel compiles in both placeholder forms',
    () => {
      const compiled = compileStubFile(
        [
          KERNEL_IMPORT,
          '',
          'export function plain(): string {',
          '  return notImplemented();',
          '}',
          '',
          'export const load: (id: string) => Promise<string> = notImplemented;',
          '',
        ].join('\n'),
      );
      expect(configOptionCodes(compiled.codes)).toStrictEqual([]);
      expect(compiled).toStrictEqual({ status: 0, codes: [] });
    },
    COMPILE_TIMEOUT_MS,
  );
});
