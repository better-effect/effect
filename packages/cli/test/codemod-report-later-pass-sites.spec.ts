import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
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
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

interface ReportSite {
  readonly outcome: string;
}

interface SiteReport {
  readonly summary: {
    readonly sites: number;
    readonly byOutcome: Readonly<Record<string, number>>;
  };
  readonly files: readonly { readonly file: string; readonly sites: readonly ReportSite[] }[];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isCounts = (value: unknown): value is Readonly<Record<string, number>> =>
  isRecord(value) && Object.values(value).every((item: unknown) => typeof item === 'number');

const isSite = (value: unknown): value is ReportSite =>
  isRecord(value) && typeof value['outcome'] === 'string';

const isFileEntry = (value: unknown): value is SiteReport['files'][number] =>
  isRecord(value) &&
  typeof value['file'] === 'string' &&
  Array.isArray(value['sites']) &&
  value['sites'].every(isSite);

function reportOf(text: string): SiteReport {
  const parsed: unknown = JSON.parse(text);
  const summary = isRecord(parsed) ? parsed['summary'] : undefined;
  const files = isRecord(parsed) ? parsed['files'] : undefined;
  const byOutcome = isRecord(summary) ? summary['byOutcome'] : undefined;
  if (
    !isRecord(summary) ||
    typeof summary['sites'] !== 'number' ||
    !isRecord(byOutcome) ||
    !isCounts(byOutcome) ||
    !Array.isArray(files) ||
    !files.every(isFileEntry)
  ) {
    return unreachable('report.json lacks the summary counts or the per-file sites');
  }
  return { summary: { sites: summary['sites'], byOutcome }, files };
}

const KEY = `import { Data, Effect } from 'effect';
export class Refused extends Data.TaggedError('Refused')<{ readonly message: string }> {}
export const requireKey = Effect.fn('requireKey')(function* (value: string | undefined) {
  const key = (value ?? '').trim();
  if (!/^sk_test_/.test(key)) {
    return yield* new Refused({ message: 'Refusing to run: the key must be a test-mode key.' });
  }
  return key;
});
`;

const KEY_TEST = `import { Effect } from 'effect';
import { expect, it } from './harness.ts';
import { requireKey } from './key.ts';

it('refuses live-mode and publishable keys', () => {
  expect(() => Effect.runSync(requireKey('sk_live_123'))).toThrow(/test-mode key/);
  expect(() => Effect.runSync(requireKey('pk_test_123'))).toThrow(/test-mode key/);
  expect(Effect.runSync(requireKey(' sk_test_abc '))).toBe('sk_test_abc');
});
`;

const LEGACY = `import { Effect } from 'effect';
import { requireKey } from './key.ts';
export function legacy(value: string): string {
  return Effect.runSync(requireKey(value));
}
`;

const TWINS = `import { Effect } from 'effect';
export const first = () => Effect.runPromise(Effect.succeed(1));
export const second = () => Effect.runPromise(Effect.succeed(1));
`;

const FILES = ['src/key.ts', 'src/key.test.ts', 'src/legacy.ts'];

const MANIFEST = JSON.stringify({ type: 'module' });

async function projectWith(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({ ...files, 'package.json': MANIFEST });
  await linkWorkspace(dir, ['core', 'wire']);
  return dir;
}

async function codemodOf(dir: string, files: readonly string[]): Promise<CodemodResult> {
  const result = await promiseOfOp(
    runCodemod({ cwd: dir, files, plugin: await loadRealPlugin() }, realPorts),
  );
  expect(result.errors).toStrictEqual([]);
  return result;
}

const applied = (result: CodemodResult): NonNullable<CodemodResult['applied']> =>
  result.applied ?? [];

const inFile = (file: string) => (site: { readonly file: string }) => site.file === file;

describe('the report accounts for a site fixed in any pass', () => {
  it('[T-1412] a site first fixable in pass 2 is applied exactly once', async () => {
    const dir = await projectWith({
      'src/key.ts': KEY,
      'src/key.test.ts': KEY_TEST,
      'src/legacy.ts': LEGACY,
    });
    const result = await codemodOf(dir, FILES);
    const later = applied(result).filter(inFile('src/key.test.ts'));
    expect(later.map((site) => [site.rule, site.messageID, site.key])).toStrictEqual([
      ['migrate-run', 'autoRun', 'Effect.runSync'],
      ['migrate-run', 'autoRun', 'Effect.runSync'],
      ['migrate-run', 'autoRun', 'Effect.runSync'],
    ]);
    expect(result.residual.filter(inFile('src/key.test.ts'))).toStrictEqual([]);
    expect(await readFileText(dir, 'src/key.test.ts')).not.toContain('Effect.runSync');
  }, 90_000);

  it('[T-1412] the report totals equal the real number of sites', async () => {
    const dir = await projectWith({
      'src/key.ts': KEY,
      'src/key.test.ts': KEY_TEST,
      'src/legacy.ts': LEGACY,
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    });
    await linkWorkspace(dir, ['cache', 'schedule', 'test']);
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
    const report = reportOf(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'));
    expect(report.summary.sites).toBe(6);
    expect(report.summary.byOutcome['fallback']).toBe(1);
    const sitesOf = (file: string): readonly ReportSite[] =>
      report.files.find((entry) => entry.file === file)?.sites ?? [];
    const rewritten = sitesOf('src/key.test.ts');
    expect(rewritten).toHaveLength(3);
    expect(rewritten.every((site) => site.outcome !== 'fallback')).toBe(true);
    expect(sitesOf('src/legacy.ts').map((site) => site.outcome)).toStrictEqual(['fallback']);
  }, 120_000);

  it('[T-1412] a site fixed in pass 1 and a site left as residual count once each', async () => {
    const dir = await projectWith({
      'src/key.ts': KEY,
      'src/key.test.ts': KEY_TEST,
      'src/legacy.ts': LEGACY,
    });
    const result = await codemodOf(dir, FILES);
    expect(
      applied(result)
        .filter(inFile('src/key.ts'))
        .map((site) => site.messageID),
    ).toStrictEqual(['autoTaggedError', 'autoGen']);
    expect(result.residual.map((site) => [site.file, site.messageID])).toStrictEqual([
      ['src/legacy.ts', 'fallbackRunSync'],
    ]);
    expect(applied(result).filter(inFile('src/legacy.ts'))).toStrictEqual([]);
    expect(applied(result)).toHaveLength(5);
  }, 90_000);

  it('[T-1412] a single-pass project is unchanged', async () => {
    const dir = await projectWith({ 'src/key.ts': KEY });
    const result = await codemodOf(dir, ['src/key.ts']);
    expect(applied(result).map((site) => site.messageID)).toStrictEqual([
      'autoTaggedError',
      'autoGen',
    ]);
    expect(result.residual).toStrictEqual([]);
  }, 90_000);

  it('[T-1412] a second run reports the same totals and changes nothing (idempotent)', async () => {
    const dir = await projectWith({
      'src/key.ts': KEY,
      'src/key.test.ts': KEY_TEST,
      'src/legacy.ts': LEGACY,
    });
    const first = await codemodOf(dir, FILES);
    const before = await Promise.all(FILES.map(async (file) => readFileText(dir, file)));
    const second = await codemodOf(dir, FILES);
    expect(await Promise.all(FILES.map(async (file) => readFileText(dir, file)))).toStrictEqual(
      before,
    );
    expect(second.changedFiles).toStrictEqual([]);
    expect(applied(second)).toStrictEqual([]);
    expect(second.residual.map((site) => [site.file, site.messageID])).toStrictEqual(
      first.residual.map((site) => [site.file, site.messageID]),
    );
  }, 90_000);

  it('[T-1412] two identical sites in one file are both counted (exceptional)', async () => {
    const dir = await projectWith({ 'src/twins.ts': TWINS });
    const result = await codemodOf(dir, ['src/twins.ts']);
    const succeed = applied(result).filter((site) => site.key === 'Effect.succeed');
    expect(succeed).toHaveLength(2);
  }, 90_000);
});
