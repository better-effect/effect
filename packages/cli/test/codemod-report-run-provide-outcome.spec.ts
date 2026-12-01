/*
# Feature: the upgrade report describes an automatic provide rewrite as applied, not as a fallback (T-1415, router upgrade run 9: `fallback 2`, `low 2`, group IL for two rewritten sites)

Background
  Given a project with a service module, an adapter layer, a command `job.pipe(Effect.provide(Layer.mergeAll(stripeLayer(key), awsSecretsLayer)))` and a test `writeOnly.pipe(Effect.provide(awsSecretsLayer))` (the router shape of T-1361)
  And the real codemod and the real report stage

Scenario: the provide sites are applied rows of the migrate-run rule
  When the codemod runs
  Then `applied` holds a `migrate-run/autoRunFactoryDeps` site for `src/command.ts` and one for `src/secrets.test.ts`
  And the key of each is the key MESSAGE_KEYS gives that message id, not `Effect.provide`

Scenario: the report rows carry the rewrite outcome
  When the upgrade writes report.json
  Then the two provide rows have group MG-01, outcome `exact` and confidence `high`
  And no row has group IL, and the summary counts `fallback` 0 and confidence `low` 0

Scenario: no Fallbacks section is written while nothing is left over
  Given the codemod residual is empty
  When the upgrade writes report.md
  Then report.md has no `## Fallbacks` section and its summary says `fallback 0`

Scenario: a data-first provide reported on `Effect.provide` text is keyed by its message (exceptional)
  Given `export const both = Effect.provide(job, awsSecretsLayer)` outside any runner
  When the codemod runs
  Then its `autoRunProvide` site is applied with the key of the message, not `Effect.provide`

Scenario: a provide the codemod cannot rewrite keeps the manual row (invalid)
  Given `Effect.provide(awsSecretsLayer)` and `Effect.provide(...layers)` that no rule rewrites
  When the upgrade writes report.json
  Then both rows keep the `Effect.provide` row (group IL, outcome `fallback`, confidence `low`) and the summary counts exactly those 2 fallbacks

Scenario: a second run changes nothing and lists nothing again (idempotent)
  Given the files the first run wrote
  When the codemod runs again
  Then `applied` is empty and no file changes

Unit tests are generated from this BDD description.
*/
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { MESSAGE_KEYS } from '@better-effect/lint';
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

const ENDPOINT = `import { Effect, Context } from 'effect';
export class OperatorSecrets extends Context.Service<OperatorSecrets, {
  readonly write: (id: string, value: string) => Effect.Effect<string, never>;
}>()('x/OperatorSecrets') {}
export class Stripe extends Context.Service<Stripe, {
  readonly key: string;
}>()('x/Stripe') {}
export const job = Effect.gen(function* () {
  const secrets = yield* OperatorSecrets;
  const stripe = yield* Stripe;
  return yield* secrets.write(stripe.key, 'v');
});
export const writeOnly = Effect.gen(function* () {
  const secrets = yield* OperatorSecrets;
  return yield* secrets.write('a', 'b');
});
`;

const SECRETS = `import { Effect, Layer } from 'effect';
import { OperatorSecrets } from './endpoint.ts';
export const awsSecretsLayer = Layer.succeed(OperatorSecrets, {
  write: (id, value) => Effect.succeed(id + value),
});
`;

const COMMAND = `import { Effect, Layer } from 'effect';
import { job, Stripe } from './endpoint.ts';
import { awsSecretsLayer } from './aws-secrets.ts';
const stripeLayer = (key: string) => Layer.succeed(Stripe, { key });
export const go = (key: string) =>
  job.pipe(Effect.provide(Layer.mergeAll(stripeLayer(key), awsSecretsLayer)));
`;

const SECRETS_TEST = `import { Effect } from 'effect';
import { writeOnly } from './endpoint.ts';
import { awsSecretsLayer } from './aws-secrets.ts';
export const write = writeOnly.pipe(Effect.provide(awsSecretsLayer));
`;

const DATA_FIRST = `import { Effect } from 'effect';
import { job } from './endpoint.ts';
import { awsSecretsLayer } from './aws-secrets.ts';
export const both = Effect.provide(job, awsSecretsLayer);
`;

const UNREWRITTEN = `import { Effect } from 'effect';
import { awsSecretsLayer } from './aws-secrets.ts';
export const curried = Effect.provide(awsSecretsLayer);
export const dynamic = (layers: unknown[]) => Effect.provide(...layers);
`;

const BASE = {
  'src/endpoint.ts': ENDPOINT,
  'src/aws-secrets.ts': SECRETS,
  'src/command.ts': COMMAND,
  'src/secrets.test.ts': SECRETS_TEST,
};
const BASE_FILES = Object.keys(BASE);

const FACTORY_DEPS_KEY = MESSAGE_KEYS['migrate-run/autoRunFactoryDeps'];
const PROVIDE_KEY = MESSAGE_KEYS['migrate-run/autoRunProvide'];

async function projectWith(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({
    ...files,
    'package.json': JSON.stringify({ type: 'module' }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  });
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

const provideSites = (result: CodemodResult, messageId: string) =>
  applied(result).filter((site) => site.rule === 'migrate-run' && site.messageId === messageId);

interface ReportSite {
  readonly from: { readonly module: string };
  readonly group: string;
  readonly outcome: string;
  readonly confidence: string;
}

interface ReportJson {
  readonly summary: {
    readonly byOutcome: Readonly<Record<string, number>>;
    readonly byConfidence: Readonly<Record<string, number>>;
    readonly byGroup: Readonly<Record<string, number>>;
  };
  readonly files: readonly { readonly file: string; readonly sites: readonly ReportSite[] }[];
}

/** Runs the whole upgrade with the real codemod and returns report.json and report.md. */
async function reportOf(
  files: Readonly<Record<string, string>>,
): Promise<{ readonly json: ReportJson; readonly markdown: string }> {
  const dir = await projectWith(files);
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
  const read = (name: string): Promise<string> => readFile(join(dir, 'be-migration', name), 'utf8');
  return {
    json: JSON.parse(await read('report.json')) as ReportJson,
    markdown: await read('report.md'),
  };
}

const rowsOf = (json: ReportJson, file: string): readonly ReportSite[] =>
  json.files.find((entry) => entry.file === file)?.sites ?? [];

describe('the report of an automatic provide rewrite (T-1415)', () => {
  it('[T-1415] the provide sites of the router shape are applied migrate-run sites keyed by their message', async () => {
    const dir = await projectWith(BASE);
    const result = await codemodOf(dir, BASE_FILES);
    const sites = provideSites(result, 'autoRunFactoryDeps');
    expect(sites.map((site) => site.file).sort()).toEqual([
      'src/command.ts',
      'src/secrets.test.ts',
    ]);
    expect(FACTORY_DEPS_KEY).toBeDefined();
    expect(sites.map((site) => site.key)).toEqual([FACTORY_DEPS_KEY, FACTORY_DEPS_KEY]);
    expect(FACTORY_DEPS_KEY).not.toBe('Effect.provide');
    expect(result.residual).toEqual([]);
  }, 90_000);

  it('[T-1415] the report rows carry the migrate-run outcome, no IL group and no low confidence', async () => {
    const { json } = await reportOf(BASE);
    const rows = ['src/command.ts', 'src/secrets.test.ts'].flatMap((file) =>
      rowsOf(json, file).filter((row) => row.from.module === FACTORY_DEPS_KEY),
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect([row.group, row.outcome, row.confidence]).toEqual(['MG-01', 'exact', 'high']);
    }
    expect(json.summary.byOutcome['fallback']).toBe(0);
    expect(json.summary.byConfidence['low']).toBe(0);
    expect(json.summary.byGroup['IL']).toBeUndefined();
  }, 120_000);

  it('[T-1415] report.md has no Fallbacks section while nothing is left over', async () => {
    const { markdown } = await reportOf(BASE);
    expect(markdown).not.toContain('## Fallbacks');
    expect(markdown).toMatch(/^Outcome .*fallback 0$/mu);
    expect(markdown).toMatch(/^Confidence .*low 0$/mu);
  }, 120_000);

  it('[T-1415] a data-first provide reported on Effect.provide text is keyed by its message (exceptional)', async () => {
    const dir = await projectWith({ ...BASE, 'src/both.ts': DATA_FIRST });
    const result = await codemodOf(dir, [...BASE_FILES, 'src/both.ts']);
    const sites = provideSites(result, 'autoRunProvide').filter(
      (site) => site.file === 'src/both.ts',
    );
    expect(sites.map((site) => site.key)).toEqual([PROVIDE_KEY]);
    expect(PROVIDE_KEY).not.toBe('Effect.provide');
  }, 90_000);

  it('[T-1415] a provide that no rule rewrites keeps its own leftover fallback row (invalid)', async () => {
    const { json } = await reportOf({ ...BASE, 'src/service.ts': UNREWRITTEN });
    const rows = rowsOf(json, 'src/service.ts');
    expect(rows.map((row) => [row.from.module, row.group, row.outcome, row.confidence])).toEqual([
      ['Effect.provide', 'IL', 'fallback', 'low'],
      ['Effect.provide', 'IL', 'fallback', 'low'],
    ]);
    expect(json.summary.byOutcome['fallback']).toBe(2);
  }, 120_000);

  it('[T-1415] a second run changes nothing and lists nothing again (idempotent)', async () => {
    const dir = await projectWith(BASE);
    await codemodOf(dir, BASE_FILES);
    const before = await Promise.all(BASE_FILES.map((file) => readFileText(dir, file)));
    const second = await codemodOf(dir, BASE_FILES);
    expect(applied(second)).toEqual([]);
    expect(second.changedFiles).toEqual([]);
    expect(await Promise.all(BASE_FILES.map((file) => readFileText(dir, file)))).toEqual(before);
  }, 90_000);
});
