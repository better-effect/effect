import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { readText } from '../../../../kernel/test/support/files.ts';
import { runNode } from '../../../../kernel/test/support/node-child.ts';
import {
  COMPILE_TIMEOUT_MS,
  compileScratch,
} from '../../../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../../../kernel/test/support/scratch-compile.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const CORE_DIR = path.join(ROOT, 'packages/core');
const PAGE_PATH = path.join(CORE_DIR, 'docs/is-transient.md');
const SOURCE_PATH = path.join(ROOT, 'packages/kernel/src/airlock.ts');
const ENTRY_PATH = path.join(CORE_DIR, 'src/index.ts');
const PACKAGE_NAME = "'@better-effect/core'";
const PAGE_LINK = 'https://better-effect.dev/api/core/isTransient';
const NO_SUMMARY = 'No summary yet.';
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: path.join(CORE_DIR, 'node_modules'),
  typetestConfigPath: path.join(CORE_DIR, 'test/tsconfig.typetest.json'),
  baseConfigPath: path.join(ROOT, 'tsconfig.base.json'),
  tscPath: path.join(ROOT, 'node_modules/typescript/lib/tsc.js'),
};

function exampleOf(page: string): string {
  const examples = page.split('\n## Examples')[1] ?? '';
  const blocks = [...examples.matchAll(/```ts[^\n]*\n([\s\S]*?)```/gu)];
  expect(blocks).toHaveLength(1);
  return blocks[0]?.[1] ?? '';
}

function summaryOf(page: string): string {
  return page.split('\n\n')[1] ?? '';
}

function blockOf(source: string): string {
  const [head = ''] = source.split('export const isTransient');
  const start = head.lastIndexOf('/**');
  return start === -1 ? '' : head.slice(start);
}

function exitOf(sample: string): number | null {
  const dir = mkdtempSync(path.join(tmpdir(), 'is-transient-page-'));
  try {
    const file = path.join(dir, 'sample.ts');
    const entry = JSON.stringify(pathToFileURL(ENTRY_PATH).href);
    writeFileSync(file, sample.replaceAll(PACKAGE_NAME, entry));
    return runNode(['--conditions=@better-effect/source', file]).status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('the isTransient doc page', () => {
  it('[ITP-01] the page states in one sentence what isTransient does', () => {
    const summary = summaryOf(readText(PAGE_PATH));
    expect(summary).not.toBe(NO_SUMMARY);
    expect(summary).toMatch(/^[^.]+\.$/u);
  });

  it(
    '[ITP-02] the sample type-checks and exits with 0',
    () => {
      const sample = exampleOf(readText(PAGE_PATH));
      expect(sample).toContain(PACKAGE_NAME);
      const typed = sample.replaceAll(PACKAGE_NAME, "'../../src/index.ts'");
      expect(compileScratch(SCRATCH_PROJECT, typed)).toStrictEqual({ status: 0, codes: [] });
      expect(exitOf(sample)).toBe(0);
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[ITP-03] a wrong expected value in any line of the sample fails the run', () => {
    const sample = exampleOf(readText(PAGE_PATH));
    const lines = sample.split('\n').filter((line) => line.startsWith('assert.equal('));
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of lines) {
      const flipped = line.endsWith(', true);')
        ? line.replace(/, true\);$/u, ', false);')
        : line.replace(/, false\);$/u, ', true);');
      expect(flipped).not.toBe(line);
      expect(exitOf(sample.replace(line, flipped))).not.toBe(0);
    }
  });

  it('[ITP-04] the doc block of isTransient has the summary of the page and a link to the page', () => {
    const block = blockOf(readText(SOURCE_PATH));
    expect(block).toContain(summaryOf(readText(PAGE_PATH)));
    expect(block.match(/@see /gu)).toHaveLength(1);
    expect(block).toContain(`@see ${PAGE_LINK}\n`);
  });
});
