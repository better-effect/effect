import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { isNumberMap, isRecord } from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

interface ReportSite {
  readonly line: number;
  readonly from: { readonly module: string };
  readonly semantics: readonly string[];
  readonly fallback?: { readonly kind: string };
}

interface ReportJSON {
  readonly summary: { readonly semantics: Readonly<Record<string, number>> };
  readonly files: readonly { readonly file: string; readonly sites: readonly ReportSite[] }[];
}

const isSite = (value: unknown): value is ReportSite =>
  isRecord(value) &&
  typeof value['line'] === 'number' &&
  isRecord(value['from']) &&
  typeof value['from']['module'] === 'string' &&
  Array.isArray(value['semantics']) &&
  value['semantics'].every((item: unknown) => typeof item === 'string') &&
  (value['fallback'] === undefined ||
    (isRecord(value['fallback']) && typeof value['fallback']['kind'] === 'string'));

const isFileEntry = (value: unknown): value is ReportJSON['files'][number] =>
  isRecord(value) &&
  typeof value['file'] === 'string' &&
  Array.isArray(value['sites']) &&
  value['sites'].every(isSite);

function reportJSONOf(text: string): ReportJSON {
  const parsed: unknown = JSON.parse(text);
  const summary = isRecord(parsed) ? parsed['summary'] : undefined;
  const files = isRecord(parsed) ? parsed['files'] : undefined;
  if (
    !isRecord(summary) ||
    !isNumberMap(summary['semantics']) ||
    !Array.isArray(files) ||
    !files.every(isFileEntry)
  ) {
    return unreachable('report.json lacks the semantics counts or the per-file sites');
  }
  return { summary: { semantics: summary['semantics'] }, files };
}

interface Report {
  readonly sites: readonly ReportSite[];
  readonly json: ReportJSON;
  readonly markdown: string;
}

const FILE = 'src/validation.ts';

async function reportOf(lines: readonly string[]): Promise<Report> {
  const dir = await makeProject({
    [FILE]: `${lines.join('\n')}\n`,
    'package.json': JSON.stringify({ type: 'module' }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  });
  await linkWorkspace(dir, ['core', 'wire']);
  const plugin = await loadRealPlugin();
  const ports = {
    ...realPorts,
    git: {
      isClean: async () => Promise.resolve(true),
      headSha: async () => Promise.resolve('abc1234'),
    },
  };
  const options: UpgradeOptions = {
    cwd: dir,
    install: false,
    bench: false,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
    stages: { codemod: async (opts, p) => valueOfOp(runCodemod({ ...opts, plugin }, p)) },
  };
  await valueOfOp(upgrade(options, ports));
  const json = reportJSONOf(await readFileText(dir, 'be-migration/report.json'));
  return {
    json,
    sites: json.files.find((entry) => entry.file === FILE)?.sites ?? [],
    markdown: await readFileText(dir, 'be-migration/report.md'),
  };
}

const sitesAt = (report: Report, line: number, module: string): readonly ReportSite[] =>
  report.sites.filter((site) => site.line === line && site.from.module === module);

const sectionOf = (markdown: string, title: string): string =>
  markdown.split(/^(?=## )/mu).find((section) => section.startsWith(`## ${title}\n`)) ?? '';

describe('the upgrade report of a schema check that can throw', () => {
  it(
    '[CT-19] a throwing check is listed with SP-35 and a pure one is not',
    async () => {
      const report = await reportOf([
        "import { Schema } from 'effect';",
        "const isEmail = (value: string): boolean => value.includes('@');",
        "export const email = Schema.makeFilter<string>((value) => isEmail(value) || 'Invalid email');",
        "export const nonEmpty = Schema.makeFilter<string>((value) => value.length > 0 || 'empty');",
      ]);
      expect(sitesAt(report, 3, 'Checks.canThrow').map((site) => site.semantics)).toStrictEqual([
        ['SP-35'],
      ]);
      expect(sitesAt(report, 4, 'Schema.makeFilter').map((site) => site.semantics)).toStrictEqual([
        [],
      ]);
      expect(report.json.summary.semantics).toStrictEqual({ 'SP-35': 1 });
      expect(report.markdown).toMatch(/^\| *3 *\|.*\| SP-35 \|$/mu);
      expect(report.markdown).toMatch(/^Semantic rules applied SP-35 ×1$/mu);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CT-20] a throwing check that is left in place is listed as a fallback with SP-35',
    async () => {
      const report = await reportOf([
        "import { Schema } from 'effect';",
        'export const email = Schema.makeFilter<string>(isEmail);',
      ]);
      expect(
        sitesAt(report, 2, 'Checks.canThrow').map((site) => [site.fallback?.kind, site.semantics]),
      ).toStrictEqual([['F3', ['SP-35']]]);
      expect(sectionOf(report.markdown, 'Fallbacks')).toMatch(/^- src\/validation\.ts:2:\d+ F3 /mu);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CT-28] [regression] an async filter that is left in place is listed as a fallback with SP-35',
    async () => {
      const report = await reportOf([
        "import { Schema } from 'effect';",
        "export const filled = Schema.makeFilter<string>(async (value) => value !== '' || 'empty');",
      ]);
      expect(
        sitesAt(report, 2, 'Checks.canThrow').map((site) => [site.fallback?.kind, site.semantics]),
      ).toStrictEqual([['F3', ['SP-35']]]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CT-21] a member expression argument that names a table key is keyed as the check',
    async () => {
      const report = await reportOf([
        "import { Schema as EffectSchema } from 'effect';",
        "const Schema = { isNonEmpty: (value: string) => value !== '' };",
        'export const nonEmpty = EffectSchema.makeFilter<string>(Schema.isNonEmpty);',
      ]);
      expect(sitesAt(report, 3, 'Checks.canThrow').map((site) => site.semantics)).toStrictEqual([
        ['SP-35'],
      ]);
      expect(report.sites.map((site) => site.from.module)).not.toContain('Schema.isNonEmpty');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
