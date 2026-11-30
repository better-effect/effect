/*
# Feature: the upgrade report lists every site any pass fixed or left (T-1412, router upgrade run 8: 3 rewritten `Effect.runSync` sites missing, sites 135 -> 132)

Background
  Given a project with `src/key.ts` exporting `requireKey = Effect.fn('requireKey')(function* (value) { ... yield* new Refused(...) ... })`
  And `src/key.test.ts` importing it and calling `Effect.runSync(requireKey(...))` in three synchronous positions (the cross-file hint makes these fixable only in pass 2, after pass 1 wrote `op(...)` in `src/key.ts`)
  And `src/legacy.ts`, a sync function that calls `Effect.runSync(requireKey(value))` and can never become async

Scenario: a site that first becomes fixable in pass 2 is applied exactly once
  When the real codemod runs
  Then `applied` holds the three `migrate-run` sites of `src/key.test.ts` with the key `Effect.runSync` and the message id `autoRun`
  And none of them is also in `residual`
  And `residual` of `src/key.test.ts` is empty

Scenario: the report totals equal the real number of sites
  When the upgrade runs with the real codemod and writes report.json
  Then `summary.sites` is 6: the two sites of `src/key.ts`, the three of `src/key.test.ts` and the one of `src/legacy.ts`
  And the three runSync sites of `src/key.test.ts` carry a rewrite outcome (not `fallback`) and the one of `src/legacy.ts` is the only `fallback`

Scenario: a site fixed in pass 1 and a site left as residual still count once each
  When the real codemod runs
  Then `applied` holds the two `src/key.ts` sites (`autoTaggedError`, `autoGen`) once each
  And `residual` holds only the `src/legacy.ts` `fallbackRunSync` site once
  And no site of `applied` is in `residual`

Scenario: a single-pass project is unchanged
  Given only `src/key.ts` (everything fixable in pass 1)
  When the real codemod runs
  Then `applied` holds exactly the two pass-1 sites, `residual` is empty and nothing is listed twice

Scenario: a second run reports the same totals and changes nothing (idempotent)
  Given the files the first run wrote
  When the codemod runs again
  Then no file changes, `applied` is empty and `residual` is the same one `fallbackRunSync` site of `src/legacy.ts`

Scenario: two identical sites in one file are both counted (exceptional)
  Given a file with two textually identical fixable calls
  When the real codemod runs
  Then `applied` holds both (the identity check only drops a site that an earlier pass already listed, never a twin from the same pass)

Unit tests are generated from this BDD description.
*/
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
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

afterAll(cleanupProjects);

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
  const result = await runCodemod({ cwd: dir, files, plugin: await loadRealPlugin() }, realPorts);
  expect(result.errors).toEqual([]);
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
    expect(later.map((site) => [site.rule, site.messageId, site.key])).toEqual([
      ['migrate-run', 'autoRun', 'Effect.runSync'],
      ['migrate-run', 'autoRun', 'Effect.runSync'],
      ['migrate-run', 'autoRun', 'Effect.runSync'],
    ]);
    expect(result.residual.filter(inFile('src/key.test.ts'))).toEqual([]);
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
      git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
    };
    const options: UpgradeOptions = {
      cwd: dir,
      install: false,
      bench: false,
      gate: false,
      reportDir: 'be-migration',
      timeout: 'wait-for-cleanup',
      importStyle: 'packages',
      allowNodeMismatch: false,
      nodeVersion: 'v24.0.0',
      stages: { codemod: (opts, p) => runCodemod({ ...opts, plugin }, p) },
    };
    await upgrade(options, ports);
    const report = JSON.parse(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8')) as {
      summary: { sites: number; byOutcome: Record<string, number> };
      files: {
        file: string;
        sites: { key: string; outcome: string }[];
      }[];
    };
    expect(report.summary.sites).toBe(6);
    expect(report.summary.byOutcome['fallback']).toBe(1);
    const sitesOf = (file: string): { key: string; outcome: string }[] =>
      report.files.find((entry) => entry.file === file)?.sites ?? [];
    const rewritten = sitesOf('src/key.test.ts');
    expect(rewritten).toHaveLength(3);
    expect(rewritten.every((site) => site.outcome !== 'fallback')).toBe(true);
    expect(sitesOf('src/legacy.ts').map((site) => site.outcome)).toEqual(['fallback']);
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
        .map((site) => site.messageId),
    ).toEqual(['autoTaggedError', 'autoGen']);
    expect(result.residual.map((site) => [site.file, site.messageId])).toEqual([
      ['src/legacy.ts', 'fallbackRunSync'],
    ]);
    expect(applied(result).filter(inFile('src/legacy.ts'))).toEqual([]);
    expect(applied(result)).toHaveLength(5);
  }, 90_000);

  it('[T-1412] a single-pass project is unchanged', async () => {
    const dir = await projectWith({ 'src/key.ts': KEY });
    const result = await codemodOf(dir, ['src/key.ts']);
    expect(applied(result).map((site) => site.messageId)).toEqual(['autoTaggedError', 'autoGen']);
    expect(result.residual).toEqual([]);
  }, 90_000);

  it('[T-1412] a second run reports the same totals and changes nothing (idempotent)', async () => {
    const dir = await projectWith({
      'src/key.ts': KEY,
      'src/key.test.ts': KEY_TEST,
      'src/legacy.ts': LEGACY,
    });
    const first = await codemodOf(dir, FILES);
    const before = await Promise.all(FILES.map((file) => readFileText(dir, file)));
    const second = await codemodOf(dir, FILES);
    expect(await Promise.all(FILES.map((file) => readFileText(dir, file)))).toEqual(before);
    expect(second.changedFiles).toEqual([]);
    expect(applied(second)).toEqual([]);
    expect(second.residual.map((site) => [site.file, site.messageId])).toEqual(
      first.residual.map((site) => [site.file, site.messageId]),
    );
  }, 90_000);

  it('[T-1412] two identical sites in one file are both counted (exceptional)', async () => {
    const dir = await projectWith({ 'src/twins.ts': TWINS });
    const result = await codemodOf(dir, ['src/twins.ts']);
    const succeed = applied(result).filter((site) => site.key === 'Effect.succeed');
    expect(succeed).toHaveLength(2);
  }, 90_000);
});
