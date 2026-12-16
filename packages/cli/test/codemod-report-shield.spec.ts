import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const STORE = `export const commit = { write: (value: string) => value };
`;

const NAMESPACE = `import { Effect } from 'effect';
import { commit } from './store.ts';
export const save = Effect.uninterruptible(commit);
`;

const NAMED = `import { uninterruptible } from 'effect/Effect';
import { commit } from './store.ts';
export const save = uninterruptible(commit);
`;

const FILES: Readonly<Record<string, string>> = {
  'src/store.ts': STORE,
  'src/namespace.ts': NAMESPACE,
  'src/named.ts': NAMED,
  'package.json': JSON.stringify({ type: 'module' }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
};

const REGION_FILES = ['src/namespace.ts', 'src/named.ts'] as const;
const REGION_KEY = 'Effect.uninterruptible';
const SHIELD_IMPORT = "import { shield } from '@better-effect/core';";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');

interface ReportSite {
  readonly rowId: string;
  readonly group: string;
  readonly semantics: readonly string[];
  readonly decisions: readonly string[];
}

interface ReportFile {
  readonly file: string;
  readonly sites: readonly ReportSite[];
}

function siteOf(value: unknown): ReportSite {
  const row = isRecord(value) ? value['row'] : undefined;
  const rowId = isRecord(row) ? row['id'] : undefined;
  const group = isRecord(value) ? value['group'] : undefined;
  const semantics = isRecord(value) ? value['semantics'] : undefined;
  const decisions = isRecord(value) ? value['decisions'] : undefined;
  if (
    typeof rowId !== 'string' ||
    typeof group !== 'string' ||
    !isStrings(semantics) ||
    !isStrings(decisions)
  ) {
    return unreachable('a report site lacks its row id, group, semantics or decisions');
  }
  return { rowId, group, semantics, decisions };
}

function reportFilesOf(text: string): readonly ReportFile[] {
  const parsed: unknown = JSON.parse(text);
  const files = isRecord(parsed) ? parsed['files'] : undefined;
  if (!Array.isArray(files)) return unreachable('report.json lacks the per-file sites');
  return files.map((entry: unknown) => {
    const file = isRecord(entry) ? entry['file'] : undefined;
    const sites = isRecord(entry) ? entry['sites'] : undefined;
    if (typeof file !== 'string' || !Array.isArray(sites)) {
      return unreachable('a report file entry lacks its name or its sites');
    }
    return { file, sites: sites.map(siteOf) };
  });
}

async function projectDir(): Promise<string> {
  const dir = await makeProject(FILES);
  await linkWorkspace(dir, ['core', 'wire']);
  return dir;
}

async function codemodOf(dir: string): Promise<CodemodResult> {
  const result = await promiseOfOp(
    runCodemod(
      {
        cwd: dir,
        files: Object.keys(FILES).filter((name) => name.endsWith('.ts')),
        plugin: await loadRealPlugin(),
      },
      realPorts,
    ),
  );
  expect(result.errors).toStrictEqual([]);
  return result;
}

async function upgradeOf(dir: string): Promise<readonly ReportFile[]> {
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
    stages: { codemod: async (opts, p) => promiseOfOp(runCodemod({ ...opts, plugin }, p)) },
  };
  await promiseOfOp(upgrade(options, ports));
  return reportFilesOf(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'));
}

const sitesOf = (files: readonly ReportFile[], file: string): readonly ReportSite[] =>
  files.find((entry) => entry.file === file)?.sites ?? [];

describe('the report of an uninterruptible region rewrite', () => {
  it('[SH-13] both region forms are applied migrate-combinators sites keyed Effect.uninterruptible', async () => {
    const result = await codemodOf(await projectDir());
    const applied = result.applied ?? [];
    for (const file of REGION_FILES) {
      const sites = applied.filter((site) => site.file === file);
      expect(
        sites.map((site) => [site.rule, site.messageID, site.key]),
        file,
      ).toStrictEqual([['migrate-combinators', 'autoShield', REGION_KEY]]);
    }
    expect(result.residual).toStrictEqual([]);
  }, 90_000);

  it('[SH-13] report.json carries the mapping key, SP-10 and D-38 for both forms and no unmapped group', async () => {
    const files = await upgradeOf(await projectDir());
    for (const file of REGION_FILES) {
      const regions = sitesOf(files, file).filter((site) => site.rowId === REGION_KEY);
      expect(regions, file).toHaveLength(1);
      expect(regions.map((site) => [site.semantics, site.decisions])).toStrictEqual([
        [['SP-10'], ['D-38']],
      ]);
    }
    const unmapped = files
      .flatMap((entry) => entry.sites)
      .filter((site) => site.group === 'unknown');
    expect(unmapped).toStrictEqual([]);
  }, 120_000);

  it('[SH-13] each rewritten file calls shield, imports it from the core package and drops the effect imports', async () => {
    const dir = await projectDir();
    await upgradeOf(dir);
    for (const file of REGION_FILES) {
      const text = await readFileText(dir, file);
      expect(text, file).toContain('shield(commit)');
      expect(text, file).toContain(SHIELD_IMPORT);
      expect(text, file).not.toContain('uninterruptible');
      expect(text, file).not.toContain("from 'effect'");
      expect(text, file).not.toContain("from 'effect/Effect'");
    }
  }, 120_000);

  it('[SH-13] a second run changes nothing (idempotent)', async () => {
    const dir = await projectDir();
    await upgradeOf(dir);
    const before = await Promise.all(REGION_FILES.map(async (file) => readFileText(dir, file)));
    expect(before.join('')).toContain('shield(commit)');
    const second = await codemodOf(dir);
    expect(second.applied ?? []).toStrictEqual([]);
    expect(second.changedFiles).toStrictEqual([]);
    expect(
      await Promise.all(REGION_FILES.map(async (file) => readFileText(dir, file))),
    ).toStrictEqual(before);
  }, 120_000);
});
