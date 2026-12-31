import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { check } from '../src/check.ts';
import { runCodemod } from '../src/codemod.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import type { CheckResult, GeneratedFile } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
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
import { BASE, CODEMOD_OK } from './support/upgrade-fakes.ts';

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });
afterAll(cleanupProjects);

const PAY = 'src/pay.ts';
const AIRLOCK = 'airlocks/http.ts';
const NEW_FILE = 'src/new.ts';
const OUTSIDE = '../outside.ts';
const REPORT_PATH = 'be-migration/report.json';
const OPTIONS = { strict: false, json: false, duplicates: false } as const;
const PACKAGE = JSON.stringify({ name: 'pay', dependencies: { '@better-effect/core': '1.0.0' } });
const ZEROS = { all: 0, wire: 0, airlock: 0 } as const;
const EFFECT_SOURCE = "import { Effect } from 'effect';\nexport const x = Effect.succeed(1);\n";
const BARE_AIRLOCK = 'airlock({ classify: (cause) => cause })';

const source = (body: readonly string[]): string =>
  [
    "import { all, airlock } from '@better-effect/core';",
    "import { wire } from '@better-effect/wire';",
    "import { ping, pong } from './api.ts';",
    ...body,
    '',
  ].join('\n');

const BARE_CALLS = source([
  'export const calls = [',
  '  all([]),',
  '  wire({}),',
  `  ${BARE_AIRLOCK},`,
  '];',
]);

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
): Promise<CheckResult> {
  const dir = await makeProject({
    'package.json': PACKAGE,
    [PAY]: text,
    ...(report === undefined ? {} : { [REPORT_PATH]: report }),
  });
  return valueOfOp(check(await projectInfo(dir), OPTIONS, ports));
}

const checkedAt = async (dir: string): Promise<CheckResult> =>
  valueOfOp(check(await projectInfo(dir), OPTIONS, realPorts));

async function upgraded(
  sourceText: string,
  files: Readonly<Record<string, string>> = {},
  stages: Partial<UpgradeStages> = {},
): Promise<string> {
  const dir = await makeProject({
    'package.json': JSON.stringify({
      name: 'option-check',
      type: 'module',
      engines: { node: '>=20' },
      dependencies: { effect: '3.0.0' },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    [PAY]: sourceText,
    ...files,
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
            ...stages,
          },
        },
        ports,
      ),
    ),
  ).toBe(0);
  return dir;
}

const QUIET_STAGES: Partial<UpgradeStages> = {
  repair: async () =>
    await Promise.resolve({
      rounds: 0,
      changedFiles: [],
      remaining: [],
      unknownFailureSites: [],
      exitCode: 0,
    }),
  check: async () =>
    await Promise.resolve({
      findings: [],
      warnings: [],
      clean: true,
      progress: { files: 1, filesWithEffect: 0 },
      exitCode: 0,
    }),
};

const generating = (
  generated: readonly GeneratedFile[],
  written: Readonly<Record<string, string>>,
): Partial<UpgradeStages> => ({
  ...QUIET_STAGES,
  generate: async (project) => {
    await writeTree(project.cwd, written);
    return generated;
  },
});

const reportFilesOf = async (dir: string) =>
  readJson(
    await readFileText(dir, REPORT_PATH),
    hasFields({ files: isListOf(hasFields({ file: isString, sha256After: isString })) }),
    'upgrade report',
  );

const findingsOf = (result: CheckResult) => result.findings.filter(({ rule }) => rule === 'CK-16');
const linesOf = (result: CheckResult): readonly (number | undefined)[] =>
  findingsOf(result).map(({ line }) => line);
const lineOf = (text: string, marker: string): number =>
  text.split('\n').findIndex((line) => line.includes(marker)) + 1;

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
      `export const oldAirlock = ${BARE_AIRLOCK};`,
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
      '  airlock({ classify: (cause) => cause, retryOnError: false }),',
      '  airlock({ ...options }),',
      '  airlock(options),',
      '  airlock(() => ping()),',
      '];',
    ]);
    expect(linesOf(await checked(text, reportOf(text, ZEROS)))).toStrictEqual([]);
  });

  it('[EOP-04] [regression] an edited file, absent or broken report, and unusable counts give no finding', async () => {
    const calls = (value: string): string =>
      source([`export const calls = [all([${value}]), wire(ping()), ${BARE_AIRLOCK}];`]);
    const text = calls('ping()');
    const unusable: readonly unknown[] = [
      undefined,
      null,
      '0',
      ...(['all', 'wire', 'airlock'] as const).flatMap((name) => [
        Object.fromEntries(Object.entries(ZEROS).filter(([key]) => key !== name)),
        { ...ZEROS, [name]: null },
        { ...ZEROS, [name]: '0' },
      ]),
    ];
    expect(linesOf(await checked(calls('pong()'), reportOf(text, ZEROS)))).toStrictEqual([]);
    expect(linesOf(await checked(text))).toStrictEqual([]);
    expect(linesOf(await checked(text, '{"files":['))).toStrictEqual([]);
    for (const count of unusable) {
      expect(linesOf(await checked(text, reportOf(text, count)))).toStrictEqual([]);
    }
  });

  it('[EOP-10] [regression] a file outside the project sources is not read and an unreadable source is skipped', async () => {
    const text = source(['export const calls = [all([ping()])];']);
    const reads: string[] = [];
    const isPay = (path: string): boolean => path.endsWith(join(PAY));
    const ports: Ports = {
      ...realPorts,
      fs: {
        ...nodeFs,
        readText: async (path) => {
          reads.push(path);
          return isPay(path) ? Promise.reject(new Error('no access')) : nodeFs.readText(path);
        },
      },
    };
    const outsideReport = JSON.stringify({
      files: [recordOf(OUTSIDE, text, ZEROS), recordOf(PAY, text, ZEROS)],
    });
    expect(linesOf(await checked(text, outsideReport, ports))).toStrictEqual([]);
    expect(reads.some((path) => path.endsWith('outside.ts'))).toBe(false);
    expect(reads.some(isPay)).toBe(true);
  });

  it('[EOP-11] [regression] an airlock file that existed before the run has no zero baseline', async () => {
    const dir = await upgraded(
      EFFECT_SOURCE,
      { [AIRLOCK]: BARE_CALLS },
      {
        ...generating([{ module: AIRLOCK, path: AIRLOCK, status: 'present' }], {}),
        codemod: async () => await Promise.resolve({ ...CODEMOD_OK, changedFiles: [] }),
      },
    );
    const report = await reportFilesOf(dir);
    expect(report.files.map(({ file }) => file)).toContain(AIRLOCK);
    expect(findingsOf(await checkedAt(dir))).toStrictEqual([]);
  });
});

describe('check CK-16 with a finding', () => {
  it('[EOP-01] each written all, wire and airlock call is a finding in source order', async () => {
    const text = source([
      'export const calls = [',
      '  all([ping()]),',
      '  wire(pong()),',
      `  ${BARE_AIRLOCK},`,
      '];',
    ]);
    const result = await checked(text, reportOf(text, ZEROS));
    expect(findingsOf(result)).toStrictEqual([
      { rule: 'CK-16', file: PAY, line: 5, message: messageOf('all') },
      { rule: 'CK-16', file: PAY, line: 6, message: messageOf('wire') },
      { rule: 'CK-16', file: PAY, line: 7, message: messageOf('airlock') },
    ]);
    expect(result.clean).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('[EOP-05] an imported alias counts and a local function with the same name does not', async () => {
    const text = [
      "import { all as combine } from '@better-effect/core';",
      'function all(value: unknown): unknown { return value; }',
      'export const local = all([pong()]);',
      'export const aliased = combine([ping()]);',
      '',
    ].join('\n');
    const result = await checked(text, reportOf(text, ZEROS));
    expect(findingsOf(result)).toStrictEqual([
      { rule: 'CK-16', file: PAY, line: 4, message: messageOf('all') },
    ]);
  });

  it('[EOP-06] a real upgrade is clean and reports two removed options after the hash moves', async () => {
    const dir = await upgraded(
      [
        "import { all } from '@better-effect/core';",
        "import { Effect } from 'effect';",
        'export const hand = all([]);',
        'export const both = Effect.all([Effect.succeed(17), Effect.succeed(23)]);',
        "export const load = Effect.tryPromise({ try: () => fetch('u'), catch: (e) => new Error(String(e)) });",
        '',
      ].join('\n'),
      {},
      QUIET_STAGES,
    );
    const migrated = await readFileText(dir, PAY);
    expect(migrated.match(/concurrency:\s*1/gu)).toHaveLength(1);
    expect(migrated.match(/retryOnError:\s*false/gu)).toHaveLength(1);
    expect(linesOf(await checkedAt(dir))).toStrictEqual([]);
    const broken = migrated
      .replace(/,\s*\{\s*concurrency:\s*1\s*\}/u, '')
      .replace(/,\s*retryOnError:\s*false/u, '');
    expect(broken).not.toMatch(/concurrency:\s*1|retryOnError/u);
    const report = await reportFilesOf(dir);
    expect(
      report.files.filter((entry) => entry.file === PAY).map(({ file }) => file),
    ).toStrictEqual([PAY]);
    const files = report.files.map((entry) =>
      entry.file === PAY
        ? { ...entry, sha256After: createHash('sha256').update(broken).digest('hex') }
        : entry,
    );
    await writeTree(dir, { [PAY]: broken, [REPORT_PATH]: JSON.stringify({ ...report, files }) });
    const result = await checkedAt(dir);
    expect(findingsOf(result)).toStrictEqual([
      {
        rule: 'CK-16',
        file: PAY,
        line: lineOf(broken, 'const both'),
        message: messageOf('all'),
      },
      {
        rule: 'CK-16',
        file: PAY,
        line: lineOf(broken, 'const load'),
        message: messageOf('airlock'),
      },
    ]);
    expect(result.clean).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('[EOP-07] a new generated airlock is checked and another new file is not', async () => {
    const written = { [AIRLOCK]: BARE_CALLS, [NEW_FILE]: BARE_CALLS };
    const dir = await upgraded(
      EFFECT_SOURCE,
      {},
      generating(
        [
          { module: AIRLOCK, path: AIRLOCK, status: 'written' },
          { module: 'src/migrated/log.ts', path: NEW_FILE, status: 'written' },
        ],
        written,
      ),
    );
    expect(findingsOf(await checkedAt(dir))).toStrictEqual([
      { rule: 'CK-16', file: AIRLOCK, line: 5, message: messageOf('all') },
      { rule: 'CK-16', file: AIRLOCK, line: 6, message: messageOf('wire') },
      { rule: 'CK-16', file: AIRLOCK, line: 7, message: messageOf('airlock') },
    ]);
  });

  it('[EOP-08] calls past the before count of their own name give exact findings', async () => {
    const text = source([
      'export const calls = [',
      '  all([ping()]),',
      '  all([pong()]),',
      '  wire(pong()),',
      '];',
    ]);
    const result = await checked(text, reportOf(text, { all: 1, wire: 0, airlock: 2 }));
    expect(findingsOf(result)).toStrictEqual([
      { rule: 'CK-16', file: PAY, line: 6, message: messageOf('all') },
      { rule: 'CK-16', file: PAY, line: 7, message: messageOf('wire') },
    ]);
  });

  it('[EOP-09] aliases, nested and optional calls count while computed keys and text lookalikes do not', async () => {
    const text = [
      "import { all as combine } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
      "import { all as kitAll } from '@better-effect/kit';",
      '// combine([ping()])',
      "export const words = 'combine([ping()])';",
      'export const aliased = combine([ping()]);',
      'export const nested = combine([',
      '  combine([pong()]),',
      ']);',
      'export const optional = combine?.([ping()]);',
      'export const fromKit = kitAll([ping()]);',
      'export const typed = combine<[]>([]);',
      'export const namespaced = core.all([ping()]);',
      'export const otherKey = combine([pong()], { other: true });',
      "export const quoted = combine([pong()], { 'concurrency': 1 });",
      "export const computed = combine([pong()], { ['concurrency']: 1 });",
      '',
    ].join('\r\n');
    const result = await checked(text, reportOf(text, ZEROS));
    expect(linesOf(result)).toStrictEqual([6, 7, 8, 10, 11, 12, 14]);
  });
});
