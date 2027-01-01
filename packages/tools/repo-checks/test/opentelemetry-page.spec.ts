import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { Parser } from 'commonmark';
import ts from 'typescript';
import { samplesOfPage } from '../../../../tools/scripts/doc-sample-blocks.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const PAGE = 'docs/recipes/opentelemetry.md';
const WHO_FLUSHES = '**Who flushes:**';
const RULES_HEADING = 'Rules for every runtime';
const OTHER_TARGETS_HEADING = 'Targets without a section';
const HEADINGS: readonly string[] = Object.freeze([
  RULES_HEADING,
  'Send spans to a collector',
  'Node',
  'Bun',
  'Deno',
  'Browsers',
  'Cloudflare Workers',
  'AWS Lambda',
  OTHER_TARGETS_HEADING,
]);
const FLUSH_CALLS: readonly (readonly [string, readonly string[]])[] = Object.freeze([
  ['Node', ['sdk.shutdown()']],
  ['Bun', ['sdk.shutdown()']],
  ['Deno', ['sdk.shutdown()']],
  ['Browsers', ['provider.forceFlush()']],
  ['Cloudflare Workers', ['ctx.waitUntil', 'provider.forceFlush()']],
  ['AWS Lambda', ['await provider.forceFlush()']],
]);
const SAMPLED_RUNTIMES: readonly string[] = Object.freeze([
  'Node',
  'Browsers',
  'Cloudflare Workers',
  'AWS Lambda',
]);
const UNSAMPLED_RUNTIMES: readonly string[] = Object.freeze(['Bun', 'Deno']);
const OTHER_TARGETS: readonly string[] = Object.freeze([
  'Lambda@Edge',
  'Akamai EdgeWorkers',
  'Fastly Compute',
]);
const ASSERT_MODULE = /^node:assert(?:\/strict)?$/u;
const MATRIX_LINK = /\]\([^)]*runtime-compat-matrix\.md(?:#[^)]*)?\)/u;
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/u;
const CATALOG_BLOCK = /^catalog:\n(?<entries>(?:(?:[ \t].*)?\n)*)/mu;
const CATALOG_ENTRY = /^\s+'?(?<name>[^':\s]+)'?:\s*(?<version>\S+)\s*$/u;

interface Section {
  readonly heading: string;
  readonly text: string;
}

function repoText(file: string): string {
  const location = path.join(REPO_ROOT, file);
  return existsSync(location) ? readFileSync(location, 'utf8') : '';
}

function headingLines(page: string): readonly number[] {
  const walker = new Parser().parse(page).walker();
  const lines: number[] = [];
  for (let step = walker.next(); step !== null; step = walker.next()) {
    const { type, level, sourcepos } = step.node;
    if (step.entering && type === 'heading' && level === 2) lines.push(sourcepos[0][0] - 1);
  }
  return lines;
}

function sectionsOf(page: string): readonly Section[] {
  const lines = page.split('\n');
  const starts = headingLines(page);
  return starts.map((start, index) => ({
    heading: (lines[start] ?? '').replace(/^\s*##\s+/u, '').trim(),
    text: lines.slice(start + 1, starts[index + 1]).join('\n'),
  }));
}

function sectionText(page: string, heading: string): string {
  return sectionsOf(page).find((section) => section.heading === heading)?.text ?? '';
}

function flushLines(page: string, heading: string): readonly string[] {
  return sectionText(page, heading)
    .split('\n')
    .filter((line) => line.startsWith(WHO_FLUSHES));
}

function importsOf(code: string): readonly string[] {
  return ts.preProcessFile(code, true, true).importedFiles.map(({ fileName }) => fileName);
}

function sampleSummary(page: string, heading: string): object {
  const { samples, problems } = samplesOfPage(PAGE, sectionText(page, heading));
  return {
    heading,
    problems: problems.length,
    samples: samples.map(({ mode, code }) => ({
      mode,
      asserts: importsOf(code).some((name) => ASSERT_MODULE.test(name)),
    })),
  };
}

function telemetryPackages(page: string): readonly string[] {
  const names = samplesOfPage(PAGE, page)
    .samples.flatMap(({ code }) => importsOf(code))
    .filter((name) => name.startsWith('@opentelemetry/'))
    .map((name) => name.split('/').slice(0, 2).join('/'));
  return [...new Set(names)];
}

function catalogVersions(workspace: string): ReadonlyMap<string, string> {
  const entries = CATALOG_BLOCK.exec(workspace)?.groups?.['entries'] ?? '';
  return new Map(
    entries.split('\n').flatMap((line): readonly (readonly [string, string])[] => {
      const { name, version } = CATALOG_ENTRY.exec(line)?.groups ?? {};
      return name === undefined || version === undefined ? [] : [[name, version]];
    }),
  );
}

function rootDevDependencies(manifest: string): Readonly<Record<string, unknown>> {
  const parsed = settleSync((): unknown => JSON.parse(manifest));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return {};
  const dependencies = parsed.value['devDependencies'];
  return isRecord(dependencies) ? dependencies : {};
}

describe('opentelemetry setup page', () => {
  it('[ODP-01] the page has the planned level 2 headings in order', () => {
    const page = repoText(PAGE);
    expect(sectionsOf(page).map(({ heading }) => heading)).toStrictEqual(HEADINGS);
  });

  it('[ODP-02] each runtime section says on one line who flushes and names the call', () => {
    const page = repoText(PAGE);
    const found = FLUSH_CALLS.map(([heading, calls]) => {
      const lines = flushLines(page, heading);
      return {
        heading,
        lines: lines.length,
        calls: calls.filter((call) => lines.some((line) => line.includes(call))),
      };
    });
    expect(found).toStrictEqual(
      FLUSH_CALLS.map(([heading, calls]) => ({ heading, lines: 1, calls })),
    );
  });

  it('[ODP-03] four runtimes have one run sample that asserts, and Bun and Deno have none', () => {
    const page = repoText(PAGE);
    const found = [...SAMPLED_RUNTIMES, ...UNSAMPLED_RUNTIMES].map((heading) =>
      sampleSummary(page, heading),
    );
    expect(found).toStrictEqual([
      ...SAMPLED_RUNTIMES.map((heading) => ({
        heading,
        problems: 0,
        samples: [{ mode: 'run', asserts: true }],
      })),
      ...UNSAMPLED_RUNTIMES.map((heading) => ({ heading, problems: 0, samples: [] })),
    ]);
  });

  it('[ODP-04] each OpenTelemetry package of a sample has an exact version in the catalog', () => {
    const packages = telemetryPackages(repoText(PAGE));
    const catalog = catalogVersions(repoText('pnpm-workspace.yaml'));
    const dependencies = rootDevDependencies(repoText('package.json'));
    expect(packages).not.toStrictEqual([]);
    expect(
      packages.map((name) => ({
        name,
        exact: EXACT_VERSION.test(catalog.get(name) ?? ''),
        dependency: dependencies[name],
      })),
    ).toStrictEqual(packages.map((name) => ({ name, exact: true, dependency: 'catalog:' })));
  });

  it('[ODP-05] the page records no values by default and names the targets with no section', () => {
    const page = repoText(PAGE);
    expect(sectionText(page, RULES_HEADING)).toContain('names and tags, not values');
    const others = sectionText(page, OTHER_TARGETS_HEADING);
    expect(OTHER_TARGETS.filter((target) => others.includes(target))).toStrictEqual(OTHER_TARGETS);
    expect(others).toMatch(MATRIX_LINK);
  });
});
