import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { readText } from '../../kernel/test/support/files.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';
import { COMPILE_TIMEOUT_MS, compileScratch } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';

const CORE_DIR = fileURLToPath(new URL('..', import.meta.url));
const REPOSITORY_DIR = join(CORE_DIR, '..', '..');
const PAGE_PATH = join(CORE_DIR, 'docs', 'run-main.md');
const ENTRY_PATH = join(CORE_DIR, 'src', 'index.ts');
const PACKAGE_NAME = "'@better-effect/core'";
const EXPECTED_EXIT_CODE = 78;
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: join(CORE_DIR, 'node_modules'),
  typetestConfigPath: join(CORE_DIR, 'test', 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};

function exampleOf(page: string): string {
  const examples = page.split('\n## Examples')[1] ?? '';
  const blocks = [...examples.matchAll(/```ts[^\n]*\n([\s\S]*?)```/gu)];
  expect(blocks).toHaveLength(1);
  return blocks[0]?.[1] ?? '';
}

describe('the runMain doc page', () => {
  it(
    '[RMN-20] the sample type-checks and exits with the code its exitCode gives',
    () => {
      const sample = exampleOf(readText(PAGE_PATH));
      expect(sample).toContain(PACKAGE_NAME);
      const typed = sample.replaceAll(PACKAGE_NAME, "'../../src/index.ts'");
      expect(compileScratch(SCRATCH_PROJECT, typed)).toStrictEqual({ status: 0, codes: [] });
      const dir = mkdtempSync(join(tmpdir(), 'run-main-sample-'));
      try {
        const file = join(dir, 'sample.ts');
        const entry = JSON.stringify(pathToFileURL(ENTRY_PATH).href);
        writeFileSync(file, sample.replaceAll(PACKAGE_NAME, entry));
        const child = runNode(['--conditions=@better-effect/source', file]);
        expect(child.status).toBe(EXPECTED_EXIT_CODE);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[RMN-21] the old pages folder of core is gone', () => {
    expect(existsSync(join(CORE_DIR, 'pages'))).toBe(false);
  });

  it('[RMN-22] the generated page keeps the prose of the old page below Examples', () => {
    const [head = '', ...rest] = readText(PAGE_PATH).split('\n## Examples');
    const tail = rest.join('\n## Examples');
    expect(head.startsWith('# runMain')).toBe(true);
    expect(head).toMatch(/```dts\n[\s\S]*runMain[\s\S]*```/u);
    for (const part of [
      '### Options',
      '### Exit codes',
      '### Shutdown order',
      '### Switch on `name`',
      'DEFAULT_EXIT_TIMEOUT',
    ]) {
      expect(tail, part).toContain(part);
    }
  });
});
