import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { check } from '../src/check.ts';
import { runCodemod } from '../src/codemod.ts';
import { addedIdempotentCalls } from '../src/idempotent-marks.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import type { CheckResult, IdempotentMark } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import { hasFields, isListOf, isRecord, readJSON } from './support/json-read.ts';
import type { Guarded, JSONRecord } from './support/json-read.ts';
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

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });
afterAll(cleanupProjects);

const PAY = 'src/pay.ts';
const OTHER = 'src/other.ts';
const OUTSIDE = '../outside.ts';
const REPORT_PATH = 'be-migration/report.json';
const OPTIONS = { strict: false, json: false, duplicates: false } as const;
const PACKAGE = JSON.stringify({ name: 'pay', dependencies: { '@better-effect/core': '1.0.0' } });
const HEAD = [
  "import { idempotent } from '@better-effect/core';",
  "import { pang, ping, pong } from './api.ts';",
  '',
  'export const pair = (): readonly unknown[] => [',
];
const CALLS = ['  idempotent(ping()),', '  idempotent(pong()),', '  idempotent(pang()),'];
const sourceOf = (lines: readonly string[]): string => [...HEAD, ...lines, '];', ''].join('\n');
const ONE = sourceOf(CALLS.slice(0, 1));
const TWO = sourceOf(CALLS.slice(0, 2));
const THREE = sourceOf(CALLS);

const markAt = (line: number): IdempotentMark => ({ file: PAY, line, op: 'pair', oldRetry: '' });

const recordOf = (file: string, source: string, count: unknown): JSONRecord => ({
  file,
  sha256After: createHash('sha256').update(source).digest('hex'),
  idempotentCallsBefore: count,
  sites: [],
});

const reportOf = (source: string, count: unknown, marks: unknown): string =>
  JSON.stringify({ files: [recordOf(PAY, source, count)], idempotentMarks: marks });

async function checked(
  source: string,
  report?: string,
  ports: Ports = realPorts,
): Promise<CheckResult> {
  const dir = await makeProject({
    'package.json': PACKAGE,
    [PAY]: source,
    ...(report === undefined ? {} : { [REPORT_PATH]: report }),
  });
  return valueOfOp(check(await projectInfo(dir), OPTIONS, ports));
}

const linesOf = (result: CheckResult): readonly (number | undefined)[] =>
  result.findings.filter((finding) => finding.rule === 'CK-18').map((finding) => finding.line);

const portsReading = (readText: Ports['fs']['readText']): Ports => ({
  ...realPorts,
  fs: { ...nodeFs, readText },
});

describe('check CK-18 without a finding', () => {
  it('[IMK-01] [regression] every call is listed', async () => {
    const report = reportOf(TWO, 0, [markAt(5), markAt(6)]);
    expect(linesOf(await checked(TWO, report))).toStrictEqual([]);
  });

  it('[IMK-02] [regression] one call is listed and one was there before, or fewer calls are left', async () => {
    for (const source of [TWO, ONE]) {
      const report = reportOf(source, 1, [markAt(6)]);
      expect(linesOf(await checked(source, report))).toStrictEqual([]);
    }
  });

  it('[IMK-03] [regression] a file edited after the report', async () => {
    expect(linesOf(await checked(THREE, reportOf(TWO, 0, [])))).toStrictEqual([]);
  });

  it('[IMK-04] [regression] a report without a usable count of the calls before the run', async () => {
    for (const count of [undefined, null, '0']) {
      expect(linesOf(await checked(TWO, reportOf(TWO, count, [])))).toStrictEqual([]);
    }
  });

  it('[IMK-05] [regression] a report without marks', async () => {
    expect(linesOf(await checked(TWO, reportOf(TWO, 0, undefined)))).toStrictEqual([]);
  });

  it('[IMK-06] [regression] a report that is broken JSON', async () => {
    const broken = reportOf(TWO, 0, []).slice(0, -1);
    expect(linesOf(await checked(TWO, broken))).toStrictEqual([]);
  });

  it('[IMK-07] [regression] no report', async () => {
    expect(linesOf(await checked(TWO))).toStrictEqual([]);
  });

  it('[IMK-12] [regression] a report path outside the listed sources is not read', async () => {
    const reads: string[] = [];
    const ports = portsReading(async (path) => {
      reads.push(path);
      return path.endsWith('outside.ts') ? TWO : nodeFs.readText(path);
    });
    const report = JSON.stringify({ files: [recordOf(OUTSIDE, TWO, 0)], idempotentMarks: [] });
    expect(linesOf(await checked(TWO, report, ports))).toStrictEqual([]);
    expect(reads.filter((path) => path.endsWith('report.json'))).not.toStrictEqual([]);
    expect(reads.filter((path) => path.endsWith('outside.ts'))).toStrictEqual([]);
  });

  it('[IMK-20] [regression] marks that are no list, or an entry without a usable member', async () => {
    const { file, line, op } = markAt(5);
    const unusable = [
      'none',
      {},
      [null],
      [markAt(5), null],
      [{ line, op }],
      [{ file: 5, line, op }],
      [{ file, op }],
      [{ file, line: '5', op }],
      [{ file, line }],
      [{ file, line, op: null }],
    ];
    for (const marks of unusable) {
      expect(linesOf(await checked(TWO, reportOf(TWO, 0, marks)))).toStrictEqual([]);
    }
  });

  it('[IMK-21] [regression] text that only looks like the call', async () => {
    const source = [
      "import * as core from '@better-effect/core';",
      "import { idempotent as safe } from '@better-effect/core';",
      '// idempotent(ping())',
      "export const words = 'idempotent(ping())';",
      'export const pair = () => [core.idempotent(ping()), safe(ping()), idempotentOp(ping())];',
      '',
    ].join('\n');
    expect(linesOf(await checked(source, reportOf(source, 0, [])))).toStrictEqual([]);
  });

  it('[IMK-23] [regression] a source file that cannot be read', async () => {
    const ports = portsReading(async (path) =>
      path.endsWith(PAY) ? Promise.reject(new Error('no access')) : nodeFs.readText(path),
    );
    expect(linesOf(await checked(TWO, reportOf(TWO, 0, []), ports))).toStrictEqual([]);
  });
});

describe('check CK-18 with a finding', () => {
  it('[IMK-08] the second of two written calls in one op is not listed', async () => {
    const result = await checked(TWO, reportOf(TWO, 0, [markAt(5)]));
    expect(result.findings).toStrictEqual([
      {
        rule: 'CK-18',
        file: PAY,
        line: 6,
        message:
          '`idempotent(` in `pair` was written by the last upgrade, but be-migration/report.json does not list it. Check that the call is safe to repeat, then add it to `idempotentMarks` in that report.',
      },
    ]);
    expect(result.clean).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('[IMK-14] a file with a call from before the run and a missing entry', async () => {
    const result = await checked(TWO, reportOf(TWO, 1, []));
    expect(result.findings.map(({ rule, file }) => ({ rule, file }))).toStrictEqual([
      { rule: 'CK-18', file: PAY },
    ]);
    expect([[5], [6]]).toContainEqual(linesOf(result));
    expect(result.clean).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('[IMK-18] the first of two written calls in one op is not listed', async () => {
    expect(linesOf(await checked(TWO, reportOf(TWO, 0, [markAt(6)])))).toStrictEqual([5]);
  });

  it('[IMK-19] the finding in a mixed file is never on the listed call', async () => {
    const lines = linesOf(await checked(THREE, reportOf(THREE, 1, [markAt(7)])));
    expect([[5], [6]]).toContainEqual(lines);
  });

  it('[IMK-22] each form of the call counts', async () => {
    const source = sourceOf([
      '  (idempotent)(ping()),',
      '  idempotent(ping() as never),',
      '  idempotent?.(ping()),',
      '  idempotent(idempotent(ping())),',
      '  idempotent(ping()), idempotent(pong()),',
    ]);
    const lines = linesOf(await checked(source, reportOf(source, 0, [])));
    expect(lines).toStrictEqual([5, 6, 7, 8, 8, 9, 9]);
  });

  it('[IMK-24] a mark whose line fits no call still leaves one finding', async () => {
    const lines = linesOf(await checked(TWO, reportOf(TWO, 0, [markAt(90)])));
    expect([[5], [6]]).toContainEqual(lines);
  });
});

const IMPORTS = [
  "import { Duration, Effect } from 'effect';",
  "import { idempotent } from '@better-effect/core';",
  "import { retry } from '@better-effect/schedule';",
].join('\n');
const WRITTEN = 'Effect.retry(Effect.timeout(ping(), Duration.millis(50)), { times: 2 })';
const BY_HAND = 'retry(idempotent(Effect.timeout(pong(), Duration.millis(60))), { times: 2 })';
const pairOf = (first: string, second: string): string =>
  `${IMPORTS}\nexport const pair = () => [\n  ${first},\n  ${second},\n];\n`;

async function expectOnlyPing(source: string, op: string): Promise<void> {
  const cwd = await makeProject({ [PAY]: source, [OTHER]: TWO });
  const plugin = await loadRealPlugin();
  const result = await valueOfOp(runCodemod({ cwd, files: [PAY, OTHER], plugin }, realPorts));
  const text = await readFileText(cwd, PAY);
  expect(text.match(/idempotent\(/gu)).toHaveLength(2);
  expect(result.idempotentCallsBefore).toStrictEqual(
    new Map([
      [PAY, 1],
      [OTHER, 2],
    ]),
  );
  const line = text.split('\n').findIndex((row) => row.includes('ping()')) + 1;
  expect(result.idempotentMarks).toStrictEqual([{ file: PAY, line, op, oldRetry: WRITTEN }]);
}

describe('marks of the codemod for CK-18', () => {
  it('[IMK-09] a hand-written and a written call in two ops', async () => {
    const source = `${IMPORTS}\nexport const manual = ${BY_HAND};\nexport const written = ${WRITTEN};\n`;
    await expectOnlyPing(source, 'written');
  });

  it('[IMK-13] the written call comes first in one op', async () => {
    await expectOnlyPing(pairOf(WRITTEN, BY_HAND), 'pair');
  });

  it('[IMK-15] the hand-written call comes first in one op', async () => {
    await expectOnlyPing(pairOf(BY_HAND, WRITTEN), 'pair');
  });

  it('[IMK-16] retries that do not line up mark each call that can be the written one', () => {
    const before = `const pair = () => [${WRITTEN}, ${BY_HAND}, ping().pipe(Effect.retry(policy))];`;
    const after = [
      'const pair = () => [retry(idempotent(timeout(ping(), 50)), { times: 2 }),',
      'retry(idempotent(timeout(pong(), 60)), { times: 2 }),',
      'retry(ping(), policy)];',
    ].join('\n');
    expect(addedIdempotentCalls(before, after)).toStrictEqual([
      { line: 1, op: 'pair', oldRetry: '' },
      { line: 2, op: 'pair', oldRetry: '' },
    ]);
  });

  it('[IMK-17] a hand-written call outside a retry gets no mark', () => {
    const before = `const safe = idempotent(save());\nconst paid = ${WRITTEN};`;
    const after = [
      'const safe = idempotent(save());',
      'const paid = retry(idempotent(timeout(ping(), 50)), { times: 2 });',
    ].join('\n');
    expect(addedIdempotentCalls(before, after)).toStrictEqual([
      { line: 2, op: 'paid', oldRetry: WRITTEN },
    ]);
  });
});

const isReport = hasFields({
  files: isListOf(isRecord),
  idempotentMarks: isListOf(isRecord),
  check: hasFields({ findings: isListOf(isRecord) }),
});

interface Upgraded {
  readonly dir: string;
  readonly report: Guarded<typeof isReport>;
}

async function upgraded(files: Readonly<Record<string, string>>): Promise<Upgraded> {
  const dir = await makeProject({
    'package.json': JSON.stringify({
      name: 'sample',
      type: 'module',
      engines: { node: '>=20' },
      dependencies: { effect: '3.0.0' },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    ...files,
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const plugin = await loadRealPlugin();
  const git = {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  };
  await valueOfOp(
    upgrade(
      {
        cwd: dir,
        install: false,
        bench: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        importStyle: 'packages',
        allowNodeMismatch: false,
        nodeVersion: 'v24.0.0',
        stages: {
          codemod: async (options, ports) => valueOfOp(runCodemod({ ...options, plugin }, ports)),
        },
      },
      { ...realPorts, git },
    ),
  );
  const report = readJSON(await readFileText(dir, REPORT_PATH), isReport, 'report.json');
  return { dir, report };
}

async function upgradeThenCheck(source: string): Promise<JSONRecord> {
  const { dir, report } = await upgraded({ [PAY]: source });
  const count = report.files.find((entry) => entry['file'] === PAY)?.['idempotentCallsBefore'];
  const complete = await valueOfOp(check(await projectInfo(dir), OPTIONS, realPorts));
  await writeTree(dir, { [REPORT_PATH]: JSON.stringify({ ...report, idempotentMarks: [] }) });
  const emptied = await valueOfOp(check(await projectInfo(dir), OPTIONS, realPorts));
  return { count, complete: linesOf(complete).length, emptied: linesOf(emptied).length };
}

const TWO_WRITTEN = pairOf(WRITTEN, WRITTEN.replace('ping()', 'pong()'));

describe('upgrade and CK-18', () => {
  it('[IMK-10] a file with two written calls', async () => {
    expect(await upgradeThenCheck(TWO_WRITTEN)).toStrictEqual({
      count: 0,
      complete: 0,
      emptied: 2,
    });
  });

  it('[IMK-11] [regression] a stale report gives no finding during the upgrade', async () => {
    const { report } = await upgraded({
      [PAY]: TWO_WRITTEN,
      [REPORT_PATH]: reportOf(TWO_WRITTEN, 0, []),
    });
    expect(report.idempotentMarks).toHaveLength(2);
    expect(report.check.findings.filter((finding) => finding['rule'] === 'CK-18')).toStrictEqual(
      [],
    );
  });

  it('[IMK-25] a file with a written and a hand-written call', async () => {
    expect(await upgradeThenCheck(pairOf(WRITTEN, BY_HAND))).toStrictEqual({
      count: 1,
      complete: 0,
      emptied: 1,
    });
  });
});
