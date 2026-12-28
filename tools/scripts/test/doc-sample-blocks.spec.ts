import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { readPages } from '../airlocks/doc-sample-io.ts';
import { samplesOfPage } from '../doc-sample-blocks.ts';
import { SAMPLE_PAGE_GLOBS } from '../doc-sample-model.ts';
import type { DocSample, SampleProblem } from '../doc-sample-model.ts';
import { runDocSamples } from '../doc-sample-run.ts';
import { WORKSPACE, fenced, pageRootWith } from './support/doc-sample-fixture.ts';

const PAGE = 'packages/alpha/docs/page.md';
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

const scan = (lines: readonly string[]) => samplesOfPage(PAGE, `${lines.join('\n')}\n`);

const sample = (
  line: number,
  code: string,
  mode: DocSample['mode'] = 'run',
  expectedExit = 0,
): DocSample => ({ page: PAGE, line, code, mode, expectedExit });

const problem = (
  line: number,
  kind: SampleProblem['kind'],
): Pick<SampleProblem, 'file' | 'line' | 'kind'> => ({
  file: PAGE,
  line,
  kind,
});

describe('doc sample blocks: reading samples from a page', () => {
  it('[DX-01] a ts block becomes a sample that records the page line of its opening fence and its code', () => {
    const scanned = scan(['# Page', '', ...fenced('ts', ['const a = 1;', 'console.log(a);'])]);
    expect(scanned.problems).toStrictEqual([]);
    expect(scanned.samples).toStrictEqual([sample(3, 'const a = 1;\nconsole.log(a);\n')]);
  });

  it('[DX-02] typescript and mts blocks are samples, and dts, text, sh, mermaid and blocks with no language are not', () => {
    const scanned = scan([
      ...fenced('typescript', ['const a = 1;']),
      ...fenced('mts', ['const b = 2;']),
      ...fenced('dts', ['export declare const c: number;']),
      ...fenced('text', ['plain']),
      ...fenced('sh', ['pnpm check']),
      ...fenced('mermaid', ['graph TD']),
      '```',
      'no language',
      '```',
    ]);
    expect(scanned.problems).toStrictEqual([]);
    expect(scanned.samples).toStrictEqual([
      sample(1, 'const a = 1;\n'),
      sample(4, 'const b = 2;\n'),
    ]);
  });

  it('[DX-03] fragment gives a fragment sample, exit=78 gives expected exit 78, and a plain block expects 0', () => {
    const scanned = scan([
      ...fenced('ts fragment', ['const a = 1;']),
      ...fenced('ts exit=78', ['process.exitCode = 78;']),
      ...fenced('ts', ['console.log(1);']),
      ...fenced('ts exit=255', ['process.exitCode = 255;']),
    ]);
    expect(scanned.problems).toStrictEqual([]);
    expect(scanned.samples).toStrictEqual([
      sample(1, 'const a = 1;\n', 'fragment'),
      sample(4, 'process.exitCode = 78;\n', 'run', 78),
      sample(7, 'console.log(1);\n'),
      sample(10, 'process.exitCode = 255;\n', 'run', 255),
    ]);
  });

  it('[DX-04] an unknown word, exit=abc, exit=0, exit=256 and fragment with exit=2 each give one marker problem on the fence line', () => {
    const infos = ['ts skip', 'ts exit=abc', 'ts exit=0', 'ts exit=256', 'ts fragment exit=2'];
    const lines = infos.flatMap((info) => fenced(info, ['const a = 1;']));
    const scanned = scan(lines);
    expect(scanned.samples).toStrictEqual([]);
    expect(scanned.problems.map(({ file, line, kind }) => ({ file, line, kind }))).toStrictEqual(
      [1, 4, 7, 10, 13].map((line) => problem(line, 'marker')),
    );
    expect(scanned.problems.every(({ message }) => message.length > 0)).toBe(true);
    expect(scanned.problems[0]?.message).toBe(
      'unknown word "skip"; use "fragment", "reference" or "exit=<1 to 255>", one of them at most',
    );
  });

  it('[DX-05] tsx, js, jsx, mjs and javascript blocks each give one language problem on the fence line', () => {
    const infos = ['tsx', 'js', 'jsx', 'mjs', 'javascript'];
    const lines = ['# Page', ...infos.flatMap((info) => fenced(info, ['const a = 1;']))];
    const scanned = scan(lines);
    expect(scanned.samples).toStrictEqual([]);
    expect(scanned.problems.map(({ file, line, kind }) => ({ file, line, kind }))).toStrictEqual(
      [2, 5, 8, 11, 14].map((line) => problem(line, 'language')),
    );
    expect(scanned.problems[0]?.message).toBe(
      'a tsx block is not a sample; write it as ts, or mark it "ts fragment"',
    );
  });

  it('[DOCI-09] acceptance DC-09: reference blocks are counted without samples or problems for supported languages', () => {
    const scanned = scan([
      ...fenced('ts reference', ['not valid TypeScript']),
      ...fenced('typescript reference', ['not valid TypeScript']),
      ...fenced('mts reference', ['not valid TypeScript']),
      ...fenced('dts reference', ['export declare const value: number;']),
      ...fenced('', ['plain text']),
    ]);
    expect(scanned).toStrictEqual({ samples: [], problems: [], references: 3 });
  });

  it('[DOCI-10] acceptance DC-10: reference cannot combine with another marker and does not change foreign language errors', () => {
    const lines = [
      ...fenced('ts reference exit=2', ['process.exitCode = 2;']),
      ...fenced('ts reference fragment', ['const value = 1;']),
      ...fenced('ts fragment reference', ['const value = 1;']),
      ...fenced('tsx reference', ['const value = 1;']),
    ];
    const scanned = scan(lines);
    expect(scanned.samples).toStrictEqual([]);
    expect(scanned.problems.map(({ file, line, kind }) => ({ file, line, kind }))).toStrictEqual(
      [1, 4, 7].map((line) => problem(line, 'marker')).concat(problem(10, 'language')),
    );
    expect(scanned.problems.map(({ message }) => message)).toStrictEqual([
      'unknown word "reference exit=2"; use "fragment", "reference" or "exit=<1 to 255>", one of them at most',
      'unknown word "reference fragment"; use "fragment", "reference" or "exit=<1 to 255>", one of them at most',
      'unknown word "fragment reference"; use "fragment", "reference" or "exit=<1 to 255>", one of them at most',
      'a tsx block is not a sample; write it as ts, or mark it "ts fragment"',
    ]);
  });

  it('[DX-06] a page with no block, an empty block and a block that is never closed give no crash and no sample', () => {
    const empty = { samples: [], problems: [], references: 0 };
    expect(scan(['# Page', '', 'Only text.'])).toStrictEqual(empty);
    expect(samplesOfPage(PAGE, '')).toStrictEqual(empty);
    expect(scan(fenced('ts', []))).toStrictEqual(empty);
    const open = scan(['# Page', '```ts', 'const a = 1;']);
    expect(open.problems).toStrictEqual([]);
    expect(open.samples.length).toBeLessThanOrEqual(1);
  });
});

describe('doc samples in the agent guide', () => {
  it('[DX-42] the cheat sheet names the zod version pinned by the schema package', () => {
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

  it('[DX-44] the cheat sheet has three runnable samples that import zod/mini by name', () => {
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

  it('[DX-37] runnable and non-runnable documentation fences contain no Valibot snippets, except the example of the schema README', () => {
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

  it('[DX-38] the real runner includes the cheat sheet and generated Model samples without problems', () => {
    const report = runDocSamples({ pageRoot: WORKSPACE, workspace: WORKSPACE });
    const expectedPages = readPages(WORKSPACE, [...SAMPLE_PAGE_GLOBS, GUIDE_GLOB, MODEL]);
    expect(expectedPages.kind).toBe('ok');
    if (expectedPages.kind !== 'ok') return;
    const guide = expectedPages.value.get(GUIDE) ?? '';
    const model = expectedPages.value.get(MODEL) ?? '';
    const targetSamples =
      samplesOfPage(GUIDE, guide).samples.length + samplesOfPage(MODEL, model).samples.length;
    expect(SAMPLE_PAGE_GLOBS).toContain(GUIDE_GLOB);
    expect(SAMPLE_PAGE_GLOBS).toContain(MODEL);
    expect(report.pages).toBe(expectedPages.value.size);
    expect(report.samples).toBeGreaterThanOrEqual(targetSamples);
    expect(targetSamples).toBeGreaterThan(0);
    expect(report.problems).toStrictEqual([]);
  }, 120_000);

  it('[DX-39] classic-only zod calls and Valibot imports each report a type problem', () => {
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
    });
    expect(valibot.problems).toHaveLength(1);
    expect(valibot.problems[0]).toMatchObject({ kind: 'type' });
    expect(valibot.problems[0]?.message).toMatch(/^TS2307: [\s\S]*'valibot'[\s\S]*$/u);
  }, 120_000);
});
