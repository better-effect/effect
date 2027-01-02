import { mkdir, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PACKAGES_DIR,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const API_DIR = join(
  PACKAGES_DIR,
  '../ze-factory/adapters/tracing/node_modules/@opentelemetry/api',
);
const FILE = 'src/invoices.ts';
const NESTED = 'src/billing/invoices.ts';
const NAMED = '{"name":"@acme/billing","type":"module"}';
const HEAD = "import { Effect, Metric } from 'effect';";
const SENT = "const sent = Metric.counter('invoices.sent', { incremental: true });";
const METER = "metrics.getMeter('@acme/billing')";

const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;
const generator = (...rows: string[]): string =>
  lines(HEAD, SENT, 'export const program = Effect.gen(function* () {', ...rows, '});');

async function migrate(
  source: string,
  files: Readonly<Record<string, string>> = { 'package.json': NAMED },
  file: string = FILE,
) {
  const dir = await makeProject({ [file]: source, ...files });
  await linkWorkspace(dir, ['core', 'kernel']);
  await mkdir(join(dir, 'node_modules/@opentelemetry'), { recursive: true });
  await symlink(API_DIR, join(dir, 'node_modules/@opentelemetry/api'));
  const options = { cwd: dir, files: [file], plugin: await loadRealPlugin() };
  const first = await valueOfOp(runCodemod(options, realPorts));
  expect(first.errors).toStrictEqual([]);
  return {
    dir,
    options,
    text: await readFileText(dir, file),
    hasNewMeters: first.hasNewMeters,
    residual: first.residual.map((site) => `${site.rule}/${site.messageID}`),
    messages: first.residual.map((site) => site.message).join('\n'),
  };
}

const CONVERTED: readonly (readonly [string, string, readonly string[]])[] = [
  [
    '[MCC-01] an update in a generator becomes add',
    generator('  yield* Metric.update(sent, 1);'),
    [`const sent = ${METER}.createCounter('invoices.sent');`, 'sent.add(1);'],
  ],
  [
    '[MCC-02] tags become attributes of add',
    generator("  yield* Metric.update(Metric.withAttributes(sent, { route: 'a' }), 1);"),
    [`const sent = ${METER}.createCounter('invoices.sent');`, "sent.add(1, { route: 'a' });"],
  ],
  [
    '[MCC-03] two counters of one file share one import',
    lines(
      HEAD,
      SENT,
      "const open = Metric.counter('invoices.open');",
      'export const program = Effect.gen(function* () {',
      '  yield* Metric.update(sent, 1);',
      '  yield* Metric.update(open, -1);',
      '});',
    ),
    [
      `const sent = ${METER}.createCounter('invoices.sent');`,
      `const open = ${METER}.createUpDownCounter('invoices.open');`,
      'sent.add(1);',
      'open.add(-1);',
    ],
  ],
];

const MANUAL = 'migrate-logging/manualCounter';
const MEMBER = 'migrate-imports/fallbackMemberWithReplacement';
const CORE = "import { op } from '@better-effect/core';";
const METRIC = "import { Metric } from 'effect';";
const updateIn = (metric: string): readonly string[] => [
  "export const work = op('work')(async ({ use }) => {",
  `  await use(Metric.update(${metric}, 3));`,
  '});',
];

const KEPT: readonly (readonly [string, string, readonly string[]])[] = [
  [
    '[MCC-04] a gauge and its update have one report',
    lines(CORE, METRIC, "const size = Metric.gauge('pool.size');", ...updateIn('size')),
    [MEMBER],
  ],
  [
    '[MCC-05] an exported counter and its update have one report',
    lines(CORE, METRIC, `export ${SENT}`, ...updateIn('sent')),
    [MANUAL],
  ],
  [
    '[MCC-06] a counter of another file has one report',
    lines(CORE, METRIC, "import { sent } from './counters.ts';", ...updateIn('sent')),
    ['migrate-logging/manualMetricUpdate'],
  ],
  [
    '[MCC-07] [regression] a file with no metric',
    lines(CORE, "export const work = op('work')(async () => 1);"),
    [],
  ],
  [
    '[MCC-09] a counter function that is not called has one report',
    lines(METRIC, 'export const make = Metric.counter;'),
    ['migrate-imports/fallbackMember'],
  ],
];

const STEPS: readonly (readonly [string, string, string])[] = [
  [
    '[MCC-11] an exported counter that can go down',
    lines(METRIC, "export const open = Metric.counter('open');"),
    'The counter `open` is used in a way that this rewrite cannot follow: it is exported. Fix: Create it by hand with `metrics.getMeter(name).createUpDownCounter(...)` from `@opentelemetry/api`',
  ],
  [
    '[MCC-12] a counter with computed options',
    lines(
      METRIC,
      "import { options } from './options.ts';",
      "const open = Metric.counter('open', options);",
    ),
    '`metrics.getMeter(name).createCounter(...)` from `@opentelemetry/api` when its `incremental` option is `true`, and with `metrics.getMeter(name).createUpDownCounter(...)` when it is not',
  ],
  [
    '[MCC-15] an update of an imported gauge',
    lines(CORE, METRIC, "import { poolSize } from './metrics.ts';", ...updateIn('poolSize')),
    '`gauge.record(value, attributes)` with the new total for a gauge',
  ],
];

describe('codemod over counters', () => {
  it.each(CONVERTED)(
    '%s, compiles, and stays on a second run',
    async (_name, source, rows) => {
      const { dir, options, text, hasNewMeters, residual } = await migrate(source);
      const written = new Set(text.split('\n').map((row) => row.trim()));
      const wanted = [...rows, "import { metrics } from '@opentelemetry/api';"];
      expect(residual).toStrictEqual([]);
      expect(hasNewMeters).toBe(true);
      expect(wanted.filter((row) => !written.has(row))).toStrictEqual([]);
      expect(text).not.toContain("from 'effect'");
      const checked = await realPorts.exec.run(
        process.execPath,
        [tscPath, '--noEmit', '--exactOptionalPropertyTypes', '-p', 'tsconfig.json'],
        dir,
      );
      expect(checked.stdout + checked.stderr).toBe('');
      const again = await valueOfOp(runCodemod(options, realPorts));
      expect(again.changedFiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each(KEPT)(
    '%s and stays as it is',
    async (_name, source, reports) => {
      const { text, hasNewMeters, residual } = await migrate(source);
      expect({ text, residual }).toStrictEqual({ text: source, residual: reports });
      expect(hasNewMeters).toBeUndefined();
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each(STEPS)(
    '%s gets the right step by hand',
    async (_name, source, step) => {
      const { text, messages } = await migrate(source);
      expect(text).toBe(source);
      expect(messages).toContain(step);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each([
    ['[MCC-13] a nearest package.json that cannot be read', 'src/billing/package.json/keep.txt'],
    ['[MCC-14] a nearest package.json with broken JSON', 'src/billing/package.json'],
  ])(
    '%s keeps the counter and does not take the name of the parent',
    async (_name, broken) => {
      const source = lines(CORE, METRIC, SENT, ...updateIn('sent'));
      const files = { 'package.json': '{"name":"root","type":"module"}', [broken]: '{ not json' };
      const { text, residual, messages } = await migrate(source, files, NESTED);
      expect({ text, residual }).toStrictEqual({ text: source, residual: [MANUAL] });
      expect(messages).toContain('the nearest `package.json` cannot be read as JSON');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MCC-08] a package with no name keeps the counter and has one report',
    async () => {
      const source = lines(CORE, METRIC, SENT, ...updateIn('sent'));
      const { text, residual } = await migrate(source, { 'package.json': '{"type":"module"}' });
      expect({ text, residual }).toStrictEqual({ text: source, residual: [MANUAL] });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MCC-10] [regression] a changed file that held a meter before has no new one',
    async () => {
      const source = lines(
        "import { metrics } from '@opentelemetry/api';",
        "import { Effect } from 'effect';",
        "export const sent = metrics.getMeter('app').createCounter('sent');",
        'export const program = Effect.gen(function* () {',
        '  return yield* Effect.succeed(1);',
        '});',
      );
      const { text, hasNewMeters } = await migrate(source);
      expect(text).not.toBe(source);
      expect(hasNewMeters).toBeUndefined();
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
