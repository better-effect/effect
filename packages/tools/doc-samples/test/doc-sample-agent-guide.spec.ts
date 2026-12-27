import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { readPages } from '../src/airlocks/doc-sample-io.ts';
import { samplesOfPage } from '../src/doc-sample-blocks.ts';
import { runDocSamples } from '../src/doc-sample-run.ts';
import { docSampleSettingsOf } from '../src/settings.ts';
import { SETTINGS, SETTINGS_FILE, WORKSPACE, pageRootWith } from './support/doc-sample-fixture.ts';

const GUIDE = 'docs/agent-guide/zod-mini-cheat-sheet.md';
const MODEL = 'docs/migration/exports/effect/schema/Model.md';
const GUIDE_GLOB = 'docs/agent-guide/*.md';
const FENCE_SCAN_GLOBS = [
  GUIDE_GLOB,
  'docs/conversion/*.md',
  'docs/migration/**/*.md',
  'docs/rules/*.md',
  'docs/recipes/**/*.md',
  'packages/*/docs/*.md',
  'packages/*/README.md',
];
const VALIBOT_PATTERN = /\b(?:@valibot\/[^\s'"`]*|drizzle-valibot|valibot)\b|\bv\.[\w$]+\s*\(/u;
const RUN_TIMEOUT_MS = 120_000;

interface CodeFence {
  readonly info: string;
  readonly code: string;
  readonly openingLine: number;
}

function closeOf(line: string, marker: string): boolean {
  const found = /^ {0,3}(`+|~+)\s*$/u.exec(line);
  if (found === null) return false;
  const closing = found[1];
  if (closing === undefined) return false;
  return closing.startsWith(marker.slice(0, 1)) && closing.length >= marker.length;
}

function codeFences(markdown: string): readonly CodeFence[] {
  const lines = markdown.split('\n');
  const fences: CodeFence[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (opening === null) continue;
    const marker = opening[1];
    const rawInfo = opening[2];
    if (marker === undefined || rawInfo === undefined) continue;
    const info = rawInfo.trim();
    const body: string[] = [];
    index += 1;
    while (index < lines.length) {
      if (closeOf(lines[index] ?? '', marker)) break;
      body.push(lines[index] ?? '');
      index += 1;
    }
    fences.push({ info, code: body.join('\n'), openingLine: index - body.length });
  }
  return fences;
}

function sourceFiles(globs: readonly string[]): readonly string[] {
  return globSync([...globs], { cwd: WORKSPACE })
    .map((file) => file.split(path.sep).join('/'))
    .toSorted();
}

describe('doc samples in the agent guide', () => {
  it('[DX-42] [regression] the cheat sheet names the zod version pinned by the schema package', () => {
    const manifest: unknown = JSON.parse(
      readFileSync(path.join(WORKSPACE, 'packages/schema/package.json'), 'utf8'),
    );
    const dependencies =
      typeof manifest === 'object' && manifest !== null && 'devDependencies' in manifest
        ? manifest.devDependencies
        : undefined;
    const version =
      typeof dependencies === 'object' && dependencies !== null && 'zod' in dependencies
        ? dependencies.zod
        : undefined;
    const file = path.join(WORKSPACE, GUIDE);
    expect(existsSync(file)).toBe(true);
    if (!existsSync(file)) return;
    const page = readFileSync(file, 'utf8');
    expect(typeof version).toBe('string');
    expect(page).toContain(`zod ${String(version)}`);
  });

  it('[DX-44] [regression] the cheat sheet has three runnable samples that import zod/mini by name', () => {
    const file = path.join(WORKSPACE, GUIDE);
    expect(existsSync(file)).toBe(true);
    if (!existsSync(file)) return;
    const page = readFileSync(file, 'utf8');
    const samples = samplesOfPage(GUIDE, page).samples;
    expect(samples.length).toBeGreaterThanOrEqual(3);
    expect(
      samples.every(({ code }) => /import\s+\{\s*z\s*\}\s+from\s+['"]zod\/mini['"]/u.test(code)),
    ).toBe(true);
  });

  it('[DX-37] [regression] runnable and non-runnable documentation fences contain no Valibot snippets, except the example of the schema README', () => {
    const matches = sourceFiles(FENCE_SCAN_GLOBS).flatMap((file) => {
      const page = readFileSync(path.join(WORKSPACE, file), 'utf8');
      const pageScan = samplesOfPage(file, page);
      const sampleLines = new Set(pageScan.samples.map(({ line }) => line));
      const problemLines = new Set(pageScan.problems.map(({ line }) => line));
      return codeFences(page).flatMap(({ info, code, openingLine }) => {
        const language = info.split(/\s+/u)[0] ?? '';
        const isParsedSample = sampleLines.has(openingLine) || problemLines.has(openingLine);
        const isNonRunLanguage = !['ts', 'typescript', 'mts'].includes(language);
        if (!isParsedSample && !isNonRunLanguage) return [];
        return VALIBOT_PATTERN.test(code) ? [`${file}: ${info}`] : [];
      });
    });
    expect(matches).toStrictEqual(['packages/schema/README.md: ts']);
  });

  it(
    '[DX-38] the real runner includes the cheat sheet and generated Model samples without problems',
    () => {
      const run = docSampleSettingsOf(SETTINGS_FILE, WORKSPACE)?.run;
      expect(run).toBeDefined();
      if (run === undefined) return;
      const report = runDocSamples({ pageRoot: WORKSPACE, workspace: WORKSPACE, settings: run });
      const expectedPages = readPages(WORKSPACE, [...run.pages, GUIDE_GLOB, MODEL]);
      expect(expectedPages.kind).toBe('ok');
      if (expectedPages.kind !== 'ok') return;
      const guide = expectedPages.value.get(GUIDE) ?? '';
      const model = expectedPages.value.get(MODEL) ?? '';
      const targetSamples =
        samplesOfPage(GUIDE, guide).samples.length + samplesOfPage(MODEL, model).samples.length;
      expect(run.pages).toContain(GUIDE_GLOB);
      expect(run.pages).toContain(MODEL);
      expect(report.pages).toBe(expectedPages.value.size);
      expect(report.samples).toBeGreaterThanOrEqual(targetSamples);
      expect(targetSamples).toBeGreaterThan(0);
      expect(report.problems).toStrictEqual([]);
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-39] classic-only zod calls and Valibot imports each report a type problem',
    () => {
      const classic = runDocSamples({
        pageRoot: pageRootWith({
          'docs/agent-guide/classic.md': [
            '# Classic-only call',
            '',
            '```ts',
            "import { z } from 'zod/mini';",
            "console.log(z.string().email().parse('person@example.com'));",
            '```',
          ],
        }),
        workspace: WORKSPACE,
        settings: SETTINGS.run,
      });
      expect(classic.problems).toHaveLength(1);
      expect(classic.problems[0]).toMatchObject({ kind: 'type' });
      expect(classic.problems[0]?.message).toMatch(/^TS2339: [\s\S]*'email'[\s\S]*$/u);

      const valibot = runDocSamples({
        pageRoot: pageRootWith({
          'docs/agent-guide/valibot.md': [
            '# Valibot import',
            '',
            '```ts',
            "import * as v from 'valibot';",
            'console.log(v.string());',
            '```',
          ],
        }),
        workspace: WORKSPACE,
        settings: SETTINGS.run,
      });
      expect(valibot.problems).toHaveLength(1);
      expect(valibot.problems[0]).toMatchObject({ kind: 'type' });
      expect(valibot.problems[0]?.message).toMatch(/^TS2307: [\s\S]*'valibot'[\s\S]*$/u);
    },
    RUN_TIMEOUT_MS,
  );
});
