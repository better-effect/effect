import type { ValueOf } from '@better-effect/core';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { agentBatch, parseCheckArgs, runCheckCommand } from '../src/check.ts';
import type { Exec, ExecResult, Fs, Ports } from '../src/ports.ts';
import type { CheckFinding } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const SUMMARY = 'Fix these, commit, run again.';

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const CLEAN_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const noop = op<{ errors: never }>('noop')(async () => 1);",
  '',
].join('\n');

function lateFiles(count: number): Record<string, string> {
  const files: Record<string, string> = { 'package.json': CLEAN_PACKAGE };
  for (let n = 1; n <= count; n += 1) {
    const name = `src/f${String(n).padStart(2, '0')}.ts`;
    files[name] = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";
  }
  return files;
}

function manyFindings(count: number): CheckFinding[] {
  const found: CheckFinding[] = [];
  for (let n = 0; n < count; n += 1) {
    found.push({
      rule: 'CK-01',
      file: `src/f${String(n).padStart(3, '0')}.ts`,
      line: 1,
      message: 'm',
    });
  }
  return found;
}

const TOO_LARGE: readonly (readonly [string, string])[] = [
  ['9007199254740992', '9007199254740992'],
  ['9007199254740993', '9007199254740993'],
  ['1000000000000000000000', '1000000000000000000000'],
  ['400 nines', '9'.repeat(400)],
];

const BATCH_SIZE_RANGE = '--batch-size needs a whole number from 1 to 9007199254740991';

const AGENT_RERUN = 'better-effect check --format=agent';

const idleExec: Exec = {
  run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};
const ports: Ports = { ...realPorts, exec: idleExec };

const LOCKFILE = [
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    dependencies:',
  '      some-lib:',
  '        specifier: 1.0.0',
  '        version: 1.0.0',
  'packages:',
  '  some-lib@1.0.0:',
  '    resolution: {integrity: sha512-aaa}',
  "  '@effect/platform@0.1.0':",
  '    resolution: {integrity: sha512-bbb}',
  'snapshots:',
  '  some-lib@1.0.0:',
  '    dependencies:',
  "      '@effect/platform': 0.1.0",
  "  '@effect/platform@0.1.0': {}",
  '',
].join('\n');

async function runUnchecked(
  args: readonly string[],
): Promise<{ outcome: ValueOf<ReturnType<typeof runCheckCommand>>; calls: string[] }> {
  const dir = await makeProject(lateFiles(1));
  const project = await projectInfo(dir);
  const calls: string[] = [];
  const refuse = (call: string) => async (): Promise<never> => {
    calls.push(call);
    return Promise.reject(new Error(`a check ran: ${call}`));
  };
  const fsPort: Fs = {
    readText: refuse('readText'),
    writeText: refuse('writeText'),
    exists: refuse('exists'),
    list: refuse('list'),
    rename: refuse('rename'),
    remove: refuse('remove'),
  };
  const outcome = await promiseOfOp(runCheckCommand(args, project, { ...ports, fs: fsPort }));
  return { outcome, calls };
}

async function expectUsageError(args: readonly string[], text: string): Promise<void> {
  expect(parseCheckArgs(args).ok).toBe(false);
  const { outcome, calls } = await runUnchecked(args);
  expect(outcome.exitCode).toBe(2);
  expect(outcome.lines.join('\n')).toContain(text);
  expect(calls).toStrictEqual([]);
}

afterAll(cleanupProjects);

describe('check agent mode', () => {
  it('[DL-49] the default batch size is a named constant of 10', () => {
    expect(CHECK_DEFAULTS.agentBatchSize).toBe(10);
    expect(Object.isFrozen(CHECK_DEFAULTS)).toBe(true);
  });

  it('[DL-49] 137 findings show the first 10 and the number left', () => {
    const batch = agentBatch(manyFindings(137).toReversed(), 10);
    expect(batch.shown).toHaveLength(10);
    expect(batch.shown.map((f) => f.file)).toStrictEqual(manyFindings(10).map((f) => f.file));
    expect(batch.total).toBe(137);
    expect(batch.left).toBe(127);
    expect(batch.summary).toBe(`10 of 137 findings shown, 127 left. ${SUMMARY}`);
  });

  it('[DL-49] fewer findings than the batch size are all shown with 0 left', () => {
    const batch = agentBatch(manyFindings(3), 10);
    expect(batch.shown).toHaveLength(3);
    expect(batch.summary).toBe(`3 of 3 findings shown, 0 left. ${SUMMARY}`);
  });

  it('[DL-49] no findings give an empty batch', () => {
    const batch = agentBatch([], 10);
    expect(batch.shown).toStrictEqual([]);
    expect(batch.summary).toBe(`0 of 0 findings shown, 0 left. ${SUMMARY}`);
  });

  it('[DL-49] the order is by file, then line, and does not depend on discovery order', () => {
    const batch = agentBatch(
      [
        { rule: 'R', file: 'b.ts', line: 9, message: 'm' },
        { rule: 'R', file: 'a.ts', line: 20, message: 'm' },
        { rule: 'R', file: 'a.ts', line: 3, message: 'm' },
        { rule: 'R', file: 'a.ts', message: 'm' },
      ],
      10,
    );
    expect(batch.shown.map((f) => `${f.file}:${String(f.line ?? '-')}`)).toStrictEqual([
      'a.ts:-',
      'a.ts:3',
      'a.ts:20',
      'b.ts:9',
    ]);
  });

  it(
    '[DL-49] the same tree shown twice gives the same batch',
    async () => {
      const dir = await makeProject(lateFiles(12));
      const first = await promiseOfOp(
        runCheckCommand(['--format=agent'], await projectInfo(dir), ports),
      );
      const second = await promiseOfOp(
        runCheckCommand(['--format=agent'], await projectInfo(dir), ports),
      );
      expect(first.exitCode).toBe(1);
      expect(first.lines).toHaveLength(11);
      expect(second.exitCode).toBe(1);
      expect(second.lines).toStrictEqual(first.lines);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] the command prints the batch of a real project',
    async () => {
      const dir = await makeProject(lateFiles(12));
      const outcome = await promiseOfOp(
        runCheckCommand(['--format=agent'], await projectInfo(dir), ports),
      );
      expect(outcome.lines).toHaveLength(11);
      expect(outcome.lines[10]).toBe(
        `2 more findings remain; fix this batch, commit, then run \`${AGENT_RERUN}\` again.`,
      );
      const files = outcome.lines.slice(0, 10).map((line) => line.split(':')[0]);
      expect(files).toStrictEqual(
        Array.from({ length: 10 }, (_, n) => `src/f${String(n + 1).padStart(2, '0')}.ts`),
      );
      for (const line of outcome.lines.slice(0, 10)) {
        expect(line).toMatch(/^src\/f\d\d\.ts:1: [^:]+: .+$/);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] warnings are not part of a batch',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': CLEAN_PACKAGE,
        'pnpm-lock.yaml': LOCKFILE,
      });
      const outcome = await promiseOfOp(
        runCheckCommand(['--format=agent'], await projectInfo(dir), ports),
      );
      expect(outcome.exitCode).toBe(0);
      expect(outcome.lines).toStrictEqual(['No findings remain.']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] --batch-size changes the batch',
    async () => {
      const dir = await makeProject(lateFiles(12));
      const outcome = await promiseOfOp(
        runCheckCommand(['--format=agent', '--batch-size', '3'], await projectInfo(dir), ports),
      );
      expect(outcome.lines).toHaveLength(4);
      expect(outcome.lines[3]).toBe(
        `9 more findings remain; fix this batch, commit, then run \`${AGENT_RERUN} --batch-size 3\` again.`,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] the exit code does not depend on the mode',
    async () => {
      const dirty = await makeProject(lateFiles(2));
      const clean = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
      for (const [dir, exitCode] of [
        [dirty, 1],
        [clean, 0],
      ] as const) {
        const agent = await promiseOfOp(
          runCheckCommand(['--format=agent'], await projectInfo(dir), ports),
        );
        const plain = await promiseOfOp(runCheckCommand([], await projectInfo(dir), ports));
        expect(agent.exitCode).toBe(exitCode);
        expect(plain.exitCode).toBe(exitCode);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[DL-49] the arguments are read', () => {
    expect(parseCheckArgs(['--format=agent'])).toStrictEqual({
      ok: true,
      options: { strict: false, json: false, agent: true },
    });
    expect(parseCheckArgs(['--format=agent', '--batch-size', '3'])).toStrictEqual({
      ok: true,
      options: { strict: false, json: false, agent: true, batchSize: 3 },
    });
  });

  it('[FA-03] --format=text reads as the text output', () => {
    expect(parseCheckArgs(['--format=text'])).toStrictEqual({
      ok: true,
      options: { strict: false, json: false },
    });
  });

  it('[FA-03] [regression] no arguments read as the text output', () => {
    expect(parseCheckArgs([])).toStrictEqual({ ok: true, options: { strict: false, json: false } });
  });

  const invalidSizes: readonly (readonly [string, string | undefined])[] = [
    ['0', '0'],
    ['-1', '-1'],
    ['abc', 'abc'],
    ['2.5', '2.5'],
    ['missing', undefined],
    ...TOO_LARGE,
  ];
  for (const [title, value] of invalidSizes) {
    it(`[DL-49] an invalid batch size (${title}) is a usage error`, async () => {
      const args = ['--format=agent', '--batch-size', ...(value === undefined ? [] : [value])];
      await expectUsageError(args, BATCH_SIZE_RANGE);
    });
  }

  it(
    '[FA-17][regression] the largest batch size and its printed command read back',
    async () => {
      const dir = await makeProject(lateFiles(12));
      const args = ['--format=agent', '--batch-size', '9007199254740991'];
      const outcome = await promiseOfOp(runCheckCommand(args, await projectInfo(dir), ports));
      expect(outcome.exitCode).toBe(1);
      expect(outcome.lines).toHaveLength(13);
      const last = outcome.lines[12] ?? '';
      expect(last).toBe(
        'This batch holds the last 12 findings; fix them, commit, then run `better-effect check --format=agent --batch-size 9007199254740991` again to confirm that none remain.',
      );
      const printed = /`better-effect check ([^`]+)`/.exec(last)?.[1] ?? '';
      const options = { strict: false, json: false, agent: true, batchSize: 9_007_199_254_740_991 };
      expect(parseCheckArgs(printed.split(' '))).toStrictEqual({ ok: true, options });
      expect(parseCheckArgs(args)).toStrictEqual({ ok: true, options });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const args of [
    ['--batch-size', '3'],
    ['--format=text', '--batch-size', '3'],
    ['--format=json', '--batch-size', '3'],
  ]) {
    it(`[FA-05] --batch-size needs --format=agent (${args.join(' ')})`, async () => {
      await expectUsageError(args, '--batch-size needs --format=agent');
    });
  }

  it('[FA-06] a bare --agent names --format=agent', async () => {
    await expectUsageError(['--agent'], '--agent is now --format=agent');
  });

  it('[FA-06] --agent=claude without --fix names --fix', async () => {
    await expectUsageError(['--agent=claude'], 'needs --fix');
  });

  for (const argument of ['--format=xml', '--format=', '--format']) {
    it(`[FA-08] a bad --format value (${argument}) is a usage error`, async () => {
      await expectUsageError([argument], '--format must be one of text, json, agent');
    });
  }

  for (const args of [
    ['--format=json', '--format=agent'],
    ['--format=agent', '--format=agent'],
  ]) {
    it(`[FA-09] --format given twice (${args.join(' ')}) is a usage error`, async () => {
      await expectUsageError(args, '--format is given twice');
    });
  }

  for (const [count, args, line] of [
    [
      11,
      ['--format=agent'],
      `1 more finding remains; fix this batch, commit, then run \`${AGENT_RERUN}\` again.`,
    ],
    [
      12,
      ['--format=agent'],
      '2 more findings remain; fix this batch, commit, then run `better-effect check --format=agent` again.',
    ],
    [
      12,
      ['--batch-size', '3', '--format=agent'],
      '9 more findings remain; fix this batch, commit, then run `better-effect check --format=agent --batch-size 3` again.',
    ],
  ] as const) {
    it(
      `[FA-12][regression] the last line with findings left (${args.join(' ')})`,
      async () => {
        const dir = await makeProject(lateFiles(count));
        const outcome = await promiseOfOp(runCheckCommand(args, await projectInfo(dir), ports));
        expect(outcome.exitCode).toBe(1);
        expect(outcome.lines.at(-1)).toBe(line);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const [count, start] of [
    [1, 'This batch holds the last finding; fix it'],
    [3, 'This batch holds the last 3 findings; fix them'],
    [10, 'This batch holds the last 10 findings; fix them'],
  ] as const) {
    it(
      `[FA-13] the last batch asks for a confirming run (findings: ${String(count)})`,
      async () => {
        const dir = await makeProject(lateFiles(count));
        const outcome = await promiseOfOp(
          runCheckCommand(['--format=agent'], await projectInfo(dir), ports),
        );
        expect(outcome.exitCode).toBe(1);
        expect(outcome.lines).toHaveLength(count + 1);
        expect(outcome.lines[count]).toBe(
          `${start}, commit, then run \`${AGENT_RERUN}\` again to confirm that none remain.`,
        );
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }
});
