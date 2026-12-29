import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkDocSamples } from '@better-effect/tools-doc-samples/docs-samples';
import { docSampleSettingsOf } from '@better-effect/tools-doc-samples/settings';
import { REPOSITORY_ROOT } from '../src/index.ts';

const SETTINGS_FILE = 'tools/config/doc-samples/doc-samples.json';
const BUNDLE_FOLDER = 'docs/conversion/';
const EXPORT_FOLDER = 'docs/migration/exports/';
const PLACEHOLDER = /\b(?:op(?:<[^()]*>)?|traced|startActiveSpan)\(\s*(['"`])name\1/u;

function pagesOf(pattern: string): readonly string[] {
  return globSync(pattern, { cwd: REPOSITORY_ROOT })
    .map((file) => file.split(path.sep).join('/'))
    .toSorted();
}

function placeholdersIn(page: string): readonly string[] {
  const lines = readFileSync(path.join(REPOSITORY_ROOT, page), 'utf8').split('\n');
  return lines.flatMap((line, index) =>
    PLACEHOLDER.test(line) ? [`${page}:${String(index + 1)}`] : [],
  );
}

describe('[DSC] op and span names in the conversion pages', () => {
  it('[DSC-01] no conversion bundle shows an op or a span with the placeholder name @DL-97', () => {
    const pages = pagesOf(`${BUNDLE_FOLDER}*.md`);
    expect(pages).not.toStrictEqual([]);
    expect(pages.flatMap(placeholdersIn)).toStrictEqual([]);
  });

  it('[DSC-02] no export page shows an op or a span with the placeholder name @DL-97', () => {
    const pages = pagesOf(`${EXPORT_FOLDER}**/*.md`);
    expect(pages).not.toStrictEqual([]);
    expect(pages.flatMap(placeholdersIn)).toStrictEqual([]);
  });

  it('[DSC-03] [regression] the docs sample check reads both conversion folders and finds no placeholder op name @DL-97', () => {
    const settings = docSampleSettingsOf(SETTINGS_FILE, REPOSITORY_ROOT);
    expect(settings).toBeDefined();
    if (settings === undefined) return;
    const { checked, findings } = checkDocSamples(REPOSITORY_ROOT, settings.check);
    const placeholders = findings.filter(
      ({ file, rule }) =>
        rule === 'placeholder-op-name' &&
        (file.startsWith(BUNDLE_FOLDER) || file.startsWith(EXPORT_FOLDER)),
    );
    expect(checked).toContain('docs/conversion/P01-docs-v4.md');
    expect(checked).toContain('docs/migration/exports/README.md');
    expect(placeholders).toStrictEqual([]);
  });
});
