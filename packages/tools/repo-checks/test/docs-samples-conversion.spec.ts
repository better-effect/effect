import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkDocSamples } from '@better-effect/tools-doc-samples/docs-samples';
import { docSampleSettingsOf } from '@better-effect/tools-doc-samples/settings';
import { REPOSITORY_ROOT } from '../src/index.ts';

const SETTINGS_FILE = 'tools/config/doc-samples/doc-samples.json';
const BUNDLE_FOLDER = 'docs/conversion/';
const EXPORT_FOLDER = 'docs/migration/exports/';
const SPEC_FOLDER = 'docs/specs/';
const PLACEHOLDER = /\b(?:op(?:<[^()]*>)?|traced|startActiveSpan)\(\s*(['"`])name\1/u;
const REFUSED_LOADERS: readonly RegExp[] = [
  /\((?:ids|keys|texts)\b[^(){}]*,\s*signal\b/u,
  /\bbatch(?:<[^()]*>)?\((?:async )?\(\w+: (?!readonly\b)/u,
  /\bbatch\(\([^()]*\) => (?:op|allSettled)\b/u,
];

function pagesOf(pattern: string): readonly string[] {
  return globSync(pattern, { cwd: REPOSITORY_ROOT })
    .map((file) => file.split(path.sep).join('/'))
    .toSorted();
}

function linesIn(page: string, matches: (line: string) => boolean): readonly string[] {
  const lines = readFileSync(path.join(REPOSITORY_ROOT, page), 'utf8').split('\n');
  return lines.flatMap((line, index) => (matches(line) ? [`${page}:${String(index + 1)}`] : []));
}

function placeholdersIn(page: string): readonly string[] {
  return linesIn(page, (line) => PLACEHOLDER.test(line));
}

function isRefusedLoader(line: string): boolean {
  return REFUSED_LOADERS.some((form) => form.test(line));
}

function refusedLoadersIn(page: string): readonly string[] {
  return linesIn(page, isRefusedLoader);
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

describe('[DSC] batch loaders in the docs', () => {
  it('[DSC-4321-1] no conversion bundle shows a loader that batch refuses @DL-348', () => {
    const pages = pagesOf(`${BUNDLE_FOLDER}*.md`);
    expect(pages).not.toStrictEqual([]);
    expect(pages.flatMap(refusedLoadersIn)).toStrictEqual([]);
  });

  it('[DSC-4321-2] no API spec shows a loader that batch refuses @DL-348', () => {
    const pages = pagesOf(`${SPEC_FOLDER}**/*.{md,ts}`);
    expect(pages).not.toStrictEqual([]);
    expect(pages.flatMap(refusedLoadersIn)).toStrictEqual([]);
  });

  it('[DSC-4321-3] no export page shows a loader that batch refuses @DL-348', () => {
    const pages = pagesOf(`${EXPORT_FOLDER}**/*.md`);
    expect(pages).not.toStrictEqual([]);
    expect(pages.flatMap(refusedLoadersIn)).toStrictEqual([]);
  });

  it('[DSC-4321-4] [regression] the loader forms separate a refused loader from a shipped one @DL-348', () => {
    const refused = [
      'batch((ids, signal) => run(load(ids), deps, { signal }))',
      'batch((texts: readonly string[], signal: AbortSignal) => embed(texts, signal))',
      'batch(async (ids: string[]) => ids.map(ok))',
      'batch((ids: readonly string[]) => allSettled(ids.map(loadOne)))',
      "batch((ids: readonly string[]) => op('load')(async () => ids.map(ok)))",
    ];
    const shipped = [
      'batch(async (ids: readonly string[], { signal }) => load(ids, { signal }))',
      'batch(loader, { maxBatch: 50 })',
      'for await (const xs of batch(stream, 100)) {}',
    ];
    expect(refused.filter(isRefusedLoader)).toStrictEqual(refused);
    expect(shipped.filter(isRefusedLoader)).toStrictEqual([]);
  });
});
