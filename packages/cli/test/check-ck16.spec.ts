import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { check } from '../src/check.ts';
import { runCodemod } from '../src/codemod.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import { hasFields, isListOf, isString, readJson } from './support/json-read.ts';
import type { JsonRecord } from './support/json-read.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';
import { BASE } from './support/upgrade-fakes.ts';

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });
afterAll(cleanupProjects);

const PAY = 'src/pay.ts';
const OUTSIDE = '../outside.ts';
const REPORT_PATH = 'be-migration/report.json';
const OPTIONS = { strict: false, json: false, duplicates: false } as const;
const PACKAGE = JSON.stringify({ name: 'pay', dependencies: { '@better-effect/core': '1.0.0' } });
const source = (body: readonly string[]): string =>
  [
    "import { all, wire, airlock } from '@better-effect/core';",
    "import { ping, pong } from './api.ts';",
    ...body,
    '',
  ].join('\n');

const recordOf = (file: string, text: string, count: unknown): JsonRecord => ({
  file,
  sha256After: createHash('sha256').update(text).digest('hex'),
  missingOptionsBefore: count,
});

const reportOf = (text: string, count: unknown): string =>
  JSON.stringify({ files: [recordOf(PAY, text, count)] });

async function checked(
  text: string,
  report?: string,
  ports: Ports = realPorts,
  extra: Readonly<Record<string, string>> = {},
): Promise<CheckResult> {
  const dir = await makeProject({
    'package.json': PACKAGE,
    [PAY]: text,
    ...extra,
    ...(report === undefined ? {} : { [REPORT_PATH]: report }),
  });
  return valueOfOp(check(await projectInfo(dir), OPTIONS, ports));
}

async function upgraded(sourceText: string): Promise<string> {
  const dir = await makeProject({
    'package.json': JSON.stringify({
      name: 'option-check',
      type: 'module',
      engines: { node: '>=20' },
      dependencies: { effect: '3.0.0' },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    [PAY]: sourceText,
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const plugin = await loadRealPlugin();
  const ports: Ports = {
    ...realPorts,
    git: {
      isClean: async () => await Promise.resolve(true),
      headSha: async () => await Promise.resolve('abc1234'),
    },
  };
  expect(
    await valueOfOp(
      upgrade(
        {
          ...BASE,
          cwd: dir,
          install: false,
          stages: {
            codemod: async (options, p) => valueOfOp(runCodemod({ ...options, plugin }, p)),
          },
        },
        ports,
      ),
    ),
  ).toBe(0);
  return dir;
}

const findingsOf = (result: CheckResult) => result.findings.filter(({ rule }) => rule === 'CK-16');
const linesOf = (result: CheckResult): readonly (number | undefined)[] =>
  findingsOf(result).map(({ line }) => line);

const messageOf = (name: 'all' | 'wire' | 'airlock'): string => {
  const option = {
    all: 'concurrency: 1',
    wire: "onBuildFailure: 'keep'",
    airlock: 'retryOnError: false',
  }[name];
  const marker = String.fromCharCode(96);
  const optionName = { all: 'concurrency', wire: 'onBuildFailure', airlock: 'retryOnError' }[name];
  return `${marker}${name}(${marker} was written by the last upgrade without ${marker}${optionName}${marker}, so it does not keep the behaviour of Effect. Add ${marker}${option}${marker} to its options.`;
};

describe('check CK-16 without a finding', () => {
  it('[EOP-02] [regression] calls that existed before the run are exactly at their per-name limits', async () => {
    const text = source([
      'export const oldAll = all([ping()]);',
      'export const oldWire = wire(ping());',
      'export const oldAirlock = airlock(() => ping());',
    ]);
    const before = { all: 1, wire: 1, airlock: 1 };
    expect(linesOf(await checked(text, reportOf(text, before)))).toStrictEqual([]);
  });

  it('[EOP-03] [regression] written options, spreads and variable options are not missing', async () => {
    const text = source([
      "const options = { concurrency: 2, onBuildFailure: 'stop', retryOnError: true };",
      'export const calls = [',
      '  all([ping()], { concurrency: 1 }),',
      '  all([ping()], { ...options }),',
      '  all([ping()], options),',
      "  wire(ping(), { onBuildFailure: 'keep' }),",
      '  wire(ping(), { ...options }),',
      '  wire(ping(), options),',
      '  airlock(() => ping(), { retryOnError: false }),',
      '  airlock(() => ping(), { ...options }),',
      '  airlock(() => ping(), options),',
      '];',
    ]);
    expect(
      linesOf(await checked(text, reportOf(text, { all: 0, wire: 0, airlock: 0 }))),
    ).toStrictEqual([]);
  });

  it('[EOP-04] [regression] an edited file, absent or broken report, and unusable counts give no finding', async () => {
    const text = source([
      'export const calls = [all([ping()]), wire(ping()), airlock(() => ping())];',
    ]);
    const edited = source([
      'export const calls = [all([pong()]), wire(ping()), airlock(() => ping())];',
    ]);
    const broken = '{"files":[';
    const unusable = [
      undefined,
      null,
      '0',
      { all: -1, wire: 0, airlock: 0 },
      { all: 0.5, wire: 0, airlock: 0 },
    ];
    expect(
      linesOf(await checked(edited, reportOf(text, { all: 0, wire: 0, airlock: 0 }))),
    ).toStrictEqual([]);
    expect(linesOf(await checked(text))).toStrictEqual([]);
    expect(linesOf(await checked(text, broken))).toStrictEqual([]);
    for (const count of unusable) {
      expect(linesOf(await checked(text, reportOf(text, count)))).toStrictEqual([]);
    }
  });

  it('[EOP-10] [regression] a file outside the project sources is not read and an unreadable source is skipped', async () => {
    const text = source(['export const calls = [all([ping()])];']);
    const reads: string[] = [];
    const ports: Ports = {
      ...realPorts,
      fs: {
        ...nodeFs,
        readText: async (path) => {
          reads.push(path);
          return path.endsWith(PAY)
            ? Promise.reject(new Error('no access'))
            : nodeFs.readText(path);
        },
      },
    };
    const outsideReport = JSON.stringify({
      files: [
        recordOf(OUTSIDE, text, { all: 0, wire: 0, airlock: 0 }),
        recordOf(PAY, text, { all: 0, wire: 0, airlock: 0 }),
      ],
    });
    expect(linesOf(await checked(text, outsideReport, ports))).toStrictEqual([]);
    expect(reads.some((path) => path.endsWith('outside.ts'))).toBe(false);
    expect(reads.some((path) => path.endsWith(PAY))).toBe(true);
  });

  it('[EOP-11] [regression] an airlock file that existed before the run has no zero baseline', async () => {
    const text = source(['export const call = airlock(() => ping());']);
    const report = JSON.stringify({
      files: [recordOf('airlocks/http.ts', text, { all: 0, wire: 0, airlock: 1 })],
      generated: { airlocks: [] },
    });
    expect(
      linesOf(await checked(text, report, realPorts, { 'airlocks/http.ts': text })),
    ).toStrictEqual([]);
  });
});

describe('check CK-16 with a finding', () => {
  it('[EOP-01] each written all, wire and airlock call is a finding in source order', async () => {
    const text = source([
      'export const calls = [',
      '  all([ping()]),',
      '  wire(pong()),',
      '  airlock(() => ping()),',
      '];',
    ]);
    const result = await checked(text, reportOf(text, { all: 0, wire: 0, airlock: 0 }));
    expect(findingsOf(result)).toStrictEqual([
      { rule: 'CK-16', file: PAY, line: 4, message: messageOf('all') },
      { rule: 'CK-16', file: PAY, line: 5, message: messageOf('wire') },
      { rule: 'CK-16', file: PAY, line: 6, message: messageOf('airlock') },
    ]);
    expect(result.clean).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('[EOP-05] an imported alias counts and a local function with the same name does not', async () => {
    const text = [
      "import { all as combine } from '@better-effect/core';",
      'function all(value: unknown): unknown { return value; }',
      'export const calls = [combine([ping()]), all([pong()])];',
      '',
    ].join('\n');
    const result = await checked(text, reportOf(text, { all: 0, wire: 0, airlock: 0 }));
    expect(findingsOf(result)).toStrictEqual([
      { rule: 'CK-16', file: PAY, line: 3, message: messageOf('all') },
    ]);
  });

  it('[EOP-06] a real upgrade is clean and reports two removed options after the hash moves', async () => {
    const original = [
      "import { Effect } from 'effect';",
      'export const first = Effect.all([Effect.succeed(17), Effect.succeed(23)]);',
      'export const second = Effect.all([Effect.succeed(31), Effect.succeed(47)]);',
      '',
    ].join('\n');
    const dir = await upgraded(original);
    const migrated = await readFileText(dir, PAY);
    expect(migrated.match(/concurrency:\s*1/gu)).toHaveLength(2);
    expect(
      linesOf(await valueOfOp(check(await projectInfo(dir), OPTIONS, realPorts))),
    ).toStrictEqual([]);
    const broken = migrated.replaceAll(/,\s*\{\s*concurrency:\s*1\s*\}/gu, '');
    expect(broken).not.toBe(migrated);
    expect(broken.match(/concurrency:\s*1/gu)).toBeNull();
    const report = readJson(
      await readFileText(dir, REPORT_PATH),
      hasFields({ files: isListOf(hasFields({ file: isString, sha256After: isString })) }),
      'upgrade report',
    );
    expect(
      report.files.filter((entry) => entry.file === PAY).map(({ file }) => file),
    ).toStrictEqual([PAY]);
    const files = report.files.map((entry) =>
      entry.file === PAY
        ? { ...entry, sha256After: createHash('sha256').update(broken).digest('hex') }
        : entry,
    );
    await writeTree(dir, { [PAY]: broken, [REPORT_PATH]: JSON.stringify({ ...report, files }) });
    const result = await valueOfOp(check(await projectInfo(dir), OPTIONS, realPorts));
    expect(findingsOf(result)).toStrictEqual([
      { rule: 'CK-16', file: PAY, line: 2, message: messageOf('all') },
      { rule: 'CK-16', file: PAY, line: 3, message: messageOf('all') },
    ]);
    expect(result.clean).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('[EOP-07] a new generated airlock is checked and another new file is not', async () => {
    const airlock = source(['export const call = airlock(() => ping());']);
    const other = source(['export const call = all([ping()]);']);
    const report = JSON.stringify({
      files: [
        recordOf('airlocks/http.ts', airlock, { all: 0, wire: 0, airlock: 0 }),
        recordOf('src/new.ts', other, { all: 0, wire: 0, airlock: 0 }),
      ],
      generated: { airlocks: ['airlocks/http.ts'], helpers: ['src/new.ts'] },
    });
    const result = await checked(airlock, report, realPorts, {
      'airlocks/http.ts': airlock,
      'src/new.ts': other,
    });
    expect(findingsOf(result)).toStrictEqual([
      { rule: 'CK-16', file: 'airlocks/http.ts', line: 4, message: messageOf('airlock') },
    ]);
  });

  it('[EOP-08] one call past the before count gives one exact finding', async () => {
    const text = source(['export const calls = [all([ping()]), all([pong()])];']);
    const result = await checked(text, reportOf(text, { all: 1, wire: 0, airlock: 0 }));
    expect(findingsOf(result)).toStrictEqual([
      { rule: 'CK-16', file: PAY, line: 3, message: messageOf('all') },
    ]);
  });

  it('[EOP-09] aliases, nested and optional calls count while computed keys and text lookalikes do not', async () => {
    const text = [
      "import { all as combine } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
      '// all([ping()])',
      "export const words = 'all([ping()])';",
      "export const calls = [combine([ping()]), combine([combine([pong()])]), combine?.([ping()]), core.all([ping()]), combine([pong()], { other: true }), combine([pong()], { 'concurrency': 1 }), combine([pong()], { ['concurrency']: 1 })];",
      '',
    ].join('\r\n');
    const result = await checked(text, reportOf(text, { all: 0, wire: 0, airlock: 0 }));
    expect(linesOf(result)).toStrictEqual([5, 5, 5, 5, 5]);
  });
});
