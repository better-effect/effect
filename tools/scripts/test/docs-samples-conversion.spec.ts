import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkDocSamples } from '../docs-samples.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CONVERSION_GLOB = 'docs/conversion/*.md';
const EXPORTS_GLOB = 'docs/migration/exports/**/*.md';
const PLACEHOLDER_CALL = /\b(?:op(?:<[^()]*>)?|traced|startActiveSpan)\(\s*(['"`])name\1/u;
const CONVERSION_PAGE = 'docs/conversion/P01-docs-v4.md';
const EXPORT_PAGE = 'docs/migration/exports/README.md';

function sortedPages(glob: string): readonly string[] {
  return globSync(glob, { cwd: REPO_ROOT })
    .map((file) => file.split(path.sep).join('/'))
    .toSorted();
}

function placeholderLines(files: readonly string[]): readonly string[] {
  return files.flatMap((file) =>
    readFileSync(path.join(REPO_ROOT, file), 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        PLACEHOLDER_CALL.test(line) ? [`${file}:${String(index + 1)}`] : [],
      ),
  );
}

describe('conversion docs use descriptive op names', () => {
  it('[DSC-01] no conversion bundle uses a placeholder op or span name @DL-97', () => {
    const files = sortedPages(CONVERSION_GLOB);

    expect(files.length).toBeGreaterThan(0);
    expect(placeholderLines(files)).toEqual([]);
  });

  it('[DSC-02] no export page uses a placeholder op or span name @DL-97', () => {
    const files = sortedPages(EXPORTS_GLOB);

    expect(files.length).toBeGreaterThan(0);
    expect(placeholderLines(files)).toEqual([]);
  });

  it('[DSC-03] [regression] the docs sample check reads both conversion folders and finds no placeholder op name @DL-97', () => {
    const report = checkDocSamples(REPO_ROOT);
    const conversionFolders = ['docs/conversion/', 'docs/migration/exports/'];

    expect(report.checked).toContain(CONVERSION_PAGE);
    expect(report.checked).toContain(EXPORT_PAGE);
    expect(
      report.findings.filter(
        ({ file, rule }) =>
          rule === 'placeholder-op-name' &&
          conversionFolders.some((folder) => file.startsWith(folder)),
      ),
    ).toEqual([]);
  });
});
