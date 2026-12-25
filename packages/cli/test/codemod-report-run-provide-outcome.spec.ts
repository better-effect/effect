import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { MESSAGE_KEYS } from '@better-effect/lint/internal';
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
import { valueOfOp } from './support/op-value.ts';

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

const factoryDepsKey = () => MESSAGE_KEYS['migrate-run/autoRunFactoryDeps'];
const provideKey = () => MESSAGE_KEYS['migrate-run/autoRunProvide'];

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
  const result = await valueOfOp(
    runCodemod({ cwd: dir, files, plugin: await loadRealPlugin() }, realPorts),
  );
  expect(result.errors).toStrictEqual([]);
  return result;
}

const applied = (result: CodemodResult): NonNullable<CodemodResult['applied']> =>
  result.applied ?? [];

const provideSites = (result: CodemodResult, messageId: string) =>
  applied(result).filter((site) => site.rule === 'migrate-run' && site.messageID === messageId);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isCounts = (value: unknown): value is Readonly<Record<string, number>> =>
  isRecord(value) && Object.values(value).every((item: unknown) => typeof item === 'number');

interface ReportSite {
  readonly from: { readonly module: string };
  readonly group: string;
  readonly outcome: string;
  readonly confidence: string;
}

interface ReportJSON {
  readonly summary: {
    readonly byOutcome: Readonly<Record<string, number>>;
    readonly byConfidence: Readonly<Record<string, number>>;
    readonly byGroup: Readonly<Record<string, number>>;
  };
  readonly files: readonly { readonly file: string; readonly sites: readonly ReportSite[] }[];
}

const isSite = (value: unknown): value is ReportSite =>
  isRecord(value) &&
  isRecord(value['from']) &&
  typeof value['from']['module'] === 'string' &&
  typeof value['group'] === 'string' &&
  typeof value['outcome'] === 'string' &&
  typeof value['confidence'] === 'string';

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
    !isCounts(summary['byOutcome']) ||
    !isCounts(summary['byConfidence']) ||
    !isCounts(summary['byGroup']) ||
    !Array.isArray(files) ||
    !files.every(isFileEntry)
  ) {
    return unreachable('report.json lacks the summary counts or the per-file sites');
  }
  return {
    summary: {
      byOutcome: summary['byOutcome'],
      byConfidence: summary['byConfidence'],
      byGroup: summary['byGroup'],
    },
    files,
  };
}

async function reportOf(
  files: Readonly<Record<string, string>>,
): Promise<{ readonly json: ReportJSON; readonly markdown: string }> {
  const dir = await projectWith(files);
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
  expect(existsSync(join(dir, 'be-migration', 'report.json'))).toBe(true);
  const read = async (name: string): Promise<string> =>
    readFile(join(dir, 'be-migration', name), 'utf8');
  return {
    json: reportJSONOf(await read('report.json')),
    markdown: await read('report.md'),
  };
}

const rowsOf = (json: ReportJSON, file: string): readonly ReportSite[] =>
  json.files.find((entry) => entry.file === file)?.sites ?? [];

describe('the report of an automatic provide rewrite (T-1415)', () => {
  it('[T-1415] the provide sites of the router shape are applied migrate-run sites keyed by their message', async () => {
    const dir = await projectWith(BASE);
    const result = await codemodOf(dir, BASE_FILES);
    const sites = provideSites(result, 'autoRunFactoryDeps');
    expect(sites.map((site) => site.file).toSorted()).toStrictEqual([
      'src/command.ts',
      'src/secrets.test.ts',
    ]);
    expect(factoryDepsKey()).toBeDefined();
    expect(sites.map((site) => site.key)).toStrictEqual([factoryDepsKey(), factoryDepsKey()]);
    expect(factoryDepsKey()).not.toBe('Effect.provide');
    expect(result.residual).toStrictEqual([]);
  }, 90_000);

  it('[T-1415] the report rows carry the migrate-run outcome, no IL group and no low confidence', async () => {
    const { json } = await reportOf(BASE);
    const rows = ['src/command.ts', 'src/secrets.test.ts'].flatMap((file) =>
      rowsOf(json, file).filter((row) => row.from.module === factoryDepsKey()),
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect([row.group, row.outcome, row.confidence]).toStrictEqual(['MG-01', 'exact', 'high']);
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
    expect(sites.map((site) => site.key)).toStrictEqual([provideKey()]);
    expect(provideKey()).not.toBe('Effect.provide');
  }, 90_000);

  it('[T-1415] a provide that no rule rewrites keeps its own leftover fallback row (invalid)', async () => {
    const { json } = await reportOf({ ...BASE, 'src/service.ts': UNREWRITTEN });
    const rows = rowsOf(json, 'src/service.ts');
    expect(
      rows.map((row) => [row.from.module, row.group, row.outcome, row.confidence]),
    ).toStrictEqual([
      ['Effect.provide', 'IL', 'fallback', 'low'],
      ['Effect.provide', 'IL', 'fallback', 'low'],
    ]);
    expect(json.summary.byOutcome['fallback']).toBe(2);
  }, 120_000);

  it('[T-1415] a second run changes nothing and lists nothing again (idempotent)', async () => {
    const dir = await projectWith(BASE);
    await codemodOf(dir, BASE_FILES);
    const before = await Promise.all(BASE_FILES.map(async (file) => readFileText(dir, file)));
    const second = await codemodOf(dir, BASE_FILES);
    expect(applied(second)).toStrictEqual([]);
    expect(second.changedFiles).toStrictEqual([]);
    expect(
      await Promise.all(BASE_FILES.map(async (file) => readFileText(dir, file))),
    ).toStrictEqual(before);
  }, 90_000);
});
