import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import { childCheck } from '../src/check/child-check.ts';
import type { PolishRequest } from '../src/polish.ts';
import type { Ports } from '../src/ports.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { cleanupProjects, makeProject, projectInfo, writeTree } from './support/project.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  LATE_SOURCE,
  FIXED_SOURCE,
  DURATION_SOURCE,
  NAPPED_SOURCE,
  TEST_SOURCE,
  USER_SOURCE,
  lateName,
  lateFiles,
  git,
  head,
  status,
  subjects,
  committedFiles,
  filesOfBatch,
  fixBatch,
  scriptedHarness,
  agentHooks,
  runAgent,
  isCheckout,
  expectNoCheckout,
  interceptingPorts,
  quickPorts,
  expectBytes,
  checkAfter,
  noProgressLine,
  CONFINEMENT,
  dogfoodLine,
  STRICT_ONLY,
  BOTH_PRESETS,
  AGENT_ARGS,
  drive,
  idle,
  OTHER_SOURCE,
  TEST_FILE,
  WEAKENED,
  FENCED,
  MIXED,
  batchSubject,
} from './support/fix-agent-fixtures.ts';
import type { Process } from './support/fix-agent-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';

const RACE_SOURCE = [
  "import { op, race } from '@better-effect/core';",
  "const a = op('a')(async () => 1);",
  "const b = op('b')(async () => 2);",
  'export const winner = race([a, b]);',
  '',
].join('\n');

afterAll(cleanupProjects);

describe('check --fix: the agent loop', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  it('[AG-10] the step-1 commit holds only what step 1 wrote', async () => {
    const { dir, outcome } = await drive({
      files: { 'src/a.ts': DURATION_SOURCE },
      hooks: (root) => ({
        generators: [
          {
            id: 'user-stages',
            generate: async () => {
              await writeTree(root, { 'src/user.ts': USER_SOURCE });
              git(root, 'add', 'src/user.ts');
              return [];
            },
          },
        ],
      }),
    });
    expect([outcome.exitCode, status(dir)]).toStrictEqual([0, 'A  src/user.ts\n']);
    expect(committedFiles(dir)).toStrictEqual(['src/a.ts']);
  });

  it('[AG-10] a rolled-back batch leaves the step-1 commit in place', async () => {
    const { dir, outcome } = await drive({ files: MIXED, act: idle });
    expect(outcome.lines).toContain(noProgressLine(1, [1, 1]));
    expect([subjects(dir).length, status(dir)]).toStrictEqual([2, '']);
    expect(committedFiles(dir)).toStrictEqual(['src/a.ts']);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
  });

  it('[AG-11] 25 findings take three batches with one commit each', async () => {
    const { dir, requests, outcome } = await drive({ files: lateFiles(25) });
    expect(requests.map((request) => request.batch.split('\n').at(-1))).toStrictEqual(
      ['10 of 25 findings shown, 15', '10 of 15 findings shown, 5', '5 of 5 findings shown, 0'].map(
        (start) => `${start} left. Fix these, commit, run again.`,
      ),
    );
    expect(requests.map((request) => filesOfBatch(request.batch).length)).toStrictEqual([
      10, 10, 5,
    ]);
    expect(requests.map((request) => request.round)).toStrictEqual([1, 2, 3]);
    expect(requests.map((request) => isCheckout(request.repo))).toStrictEqual([true, true, true]);
    expect(subjects(dir)).toStrictEqual([
      'base',
      batchSubject(1, 25, 15),
      batchSubject(2, 15, 5),
      batchSubject(3, 5, 0),
    ]);
    expect([outcome.exitCode, status(dir)]).toStrictEqual([0, '']);
    expectNoCheckout(dir, requests);
  });

  const childProcessPorts = (children: Process[] = []): Ports =>
    interceptingPorts(async (call) => {
      if (!call.args.includes('--format=json')) return undefined;
      children.push(call);
      const result = await valueOfOp(
        check(
          await projectInfo(call.cwd),
          { strict: call.args.includes('--strict'), json: true },
          quickPorts,
        ),
      );
      return {
        code: result.exitCode,
        stdout: JSON.stringify({ presets: result.presets, findings: result.findings }),
        stderr: '',
      };
    });

  it('[CHK-41] [regression] the loop commits a batch when every check runs as a child process', async () => {
    const children: Process[] = [];
    const { dir, outcome } = await drive({
      hooks: () => ({ check: childCheck }),
      ports: () => childProcessPorts(children),
    });
    expect([outcome.exitCode, status(dir)]).toStrictEqual([0, '']);
    expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
    expect(children.length).toBeGreaterThanOrEqual(3);
    expect(new Set(children.map((call) => call.command))).toStrictEqual(
      new Set([process.execPath]),
    );
  });

  it('[CHK-42] [regression] the loop stops without a commit when the child check fails', async () => {
    const { dir, base, requests, outcome } = await drive({
      hooks: () => ({ check: childCheck }),
      ports: () =>
        interceptingPorts(async (call) =>
          call.args.includes('--format=json')
            ? Promise.resolve({ code: 2, stdout: '', stderr: 'child exploded' })
            : undefined,
        ),
    });
    expect(outcome.exitCode).toBe(7);
    expect(outcome.lines.join('\n')).toContain('child exploded');
    expect([requests, head(dir), status(dir)]).toStrictEqual([[], base, '']);
  });

  it('[CHK-43] a plain-file scope gives the agent no finding of a migrate-only rule', async () => {
    const { requests, outcome, text } = await drive({
      files: { 'src/plain.ts': RACE_SOURCE, 'src/late.ts': LATE_SOURCE },
      scope: ['src/plain.ts'],
      act: idle,
      hooks: () => ({ check: childCheck }),
      ports: () => childProcessPorts(),
    });
    expect(requests).toStrictEqual([]);
    expect(text).not.toContain('race-semantics');
    expect([outcome.exitCode, outcome.lines.at(-1)]).toStrictEqual([
      0,
      dogfoodLine([0, 0, 0, 0], STRICT_ONLY),
    ]);
  });

  const ag12Cases: readonly [
    string,
    (request: PolishRequest) => Promise<void>,
    readonly [number, number],
    readonly string[],
  ][] = [
    ['changes nothing', idle, [1, 1], []],
    [
      'adds a finding',
      async (request) => writeTree(request.repo, { 'src/extra.ts': LATE_SOURCE }),
      [1, 2],
      ['src/extra.ts'],
    ],
  ];

  for (const [title, act, counts, files] of ag12Cases) {
    it(`[AG-12] a batch that ${title} never reaches the tree and stops the loop`, async () => {
      const { dir, base, requests, outcome } = await drive({ act });
      expect(outcome.lines).toContain(noProgressLine(1, counts, files));
      expect([outcome.exitCode, requests.length, head(dir), status(dir)]).toStrictEqual([
        1,
        1,
        base,
        '',
      ]);
      expect(existsSync(join(dir, 'src/extra.ts'))).toBe(false);
      expectNoCheckout(dir, requests);
    });
  }

  const ag13Cases: readonly [string, readonly string[], (repo: string) => Promise<void>, string][] =
    [
      [
        'deletes a test',
        [],
        async (repo) => rm(join(repo, TEST_FILE)),
        `fence violated: ${TEST_FILE}`,
      ],
      [
        'skips a test',
        [],
        async (repo) => writeTree(repo, { [TEST_FILE]: TEST_SOURCE.replace('it(', 'it.skip(') }),
        `fence violated: ${TEST_FILE}`,
      ],
      [
        'loosens a matcher',
        [],
        async (repo) => writeTree(repo, { [TEST_FILE]: WEAKENED }),
        `fence violated: ${TEST_FILE}`,
      ],
      [
        'edits a file outside the scope',
        [lateName(1)],
        async (repo) => writeTree(repo, { 'src/other.ts': USER_SOURCE }),
        'outside the scope: src/other.ts',
      ],
    ];

  for (const [title, scope, tamper, reason] of ag13Cases) {
    it(`[AG-13] a batch that ${title} is dropped with the reason`, async () => {
      const { dir, base, requests, outcome, text } = await drive({
        files: FENCED,
        scope,
        act: async (request) => {
          await fixBatch(request);
          await tamper(request.repo);
        },
      });
      expect(text).toContain(reason);
      expect([outcome.exitCode, requests.length, head(dir), status(dir)]).toStrictEqual([
        1,
        1,
        base,
        '',
      ]);
      await expectBytes(dir, FENCED);
      expectNoCheckout(dir, requests);
    });
  }

  it('[AG-14] an agent that fails leaves the tree untouched', async () => {
    const { dir, base, requests, outcome, text } = await drive({
      act: async (request) => {
        await fixBatch(request);
        return Promise.reject(new Error('boom'));
      },
    });
    expect(text).toContain('agent failed: boom');
    expect([outcome.exitCode, head(dir), status(dir)]).toStrictEqual([1, base, '']);
    expectNoCheckout(dir, requests);
  });

  it('[AG-15] the last line gives the counts of both steps', async () => {
    const files = { 'src/a.ts': DURATION_SOURCE, ...lateFiles(2) };
    const { outcome } = await drive({ files });
    expect([outcome.exitCode, outcome.lines.at(-1)]).toStrictEqual([
      0,
      dogfoodLine([3, 1, 2, 0], STRICT_ONLY),
    ]);
  });

  it('[AG-15] a run that stops early counts what is left', async () => {
    const { requests, outcome } = await drive({
      files: lateFiles(2),
      act: async (request) => {
        if (request.round === 1) await writeTree(request.repo, { [lateName(1)]: FIXED_SOURCE });
      },
    });
    expect(outcome.lines).toContain(noProgressLine(2, [1, 1]));
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([2, 0, 1, 1], BOTH_PRESETS));
    expect([outcome.exitCode, requests.length]).toStrictEqual([1, 2]);
  });

  it('[AG-39] a batch with no progress names each added, changed and deleted file', async () => {
    const files = { ...lateFiles(2), 'src/other.ts': 'export const other = 1;\n' };
    const { dir, base, outcome, requests } = await drive({
      files,
      act: async (request) => {
        await writeTree(request.repo, {
          'src/extra.ts': LATE_SOURCE,
          'src/f01.ts': FIXED_SOURCE,
        });
        await rm(join(request.repo, 'src/other.ts'));
      },
    });
    expect(outcome.lines).toContain(
      noProgressLine(1, [2, 2], ['src/extra.ts', 'src/f01.ts', 'src/other.ts']),
    );
    expect([head(dir), status(dir)]).toStrictEqual([base, '']);
    expectNoCheckout(dir, requests);
  });

  it('[AG-40] [regression] the findings that stay are listed after the stopped batch line', async () => {
    const { outcome } = await drive({ act: idle });
    const stopped = outcome.lines.findIndex((line) =>
      line.includes('batch 1 stopped: no progress'),
    );
    const finding = outcome.lines.findIndex((line) => line.startsWith('src/f01.ts:'));
    expect(stopped).toBeGreaterThanOrEqual(0);
    expect(finding).toBeGreaterThan(stopped);
  });

  const ag16Cases: readonly [string, boolean, string, number][] = [
    ['in the checkout applies nothing', true, 'checkout boom', 1],
    ['of the live tree after publication keeps the commit', false, 'live boom', 2],
  ];

  for (const [title, inCheckout, boom, commits] of ag16Cases) {
    it(`[AG-16] a check that throws ${title} and exits 7`, async () => {
      const { dir, requests, outcome, text } = await drive({
        hooks: (root, seen) => {
          const base = head(root);
          return {
            check: checkAfter(async (cwd) => {
              const due = inCheckout ? seen.length > 0 : head(root) !== base;
              return isCheckout(cwd) === inCheckout && due
                ? Promise.reject(new Error(boom))
                : undefined;
            }),
          };
        },
      });
      expect(text).toContain(`better-effect check: internal error: ${boom}`);
      expect([outcome.exitCode, subjects(dir).length, status(dir)]).toStrictEqual([7, commits, '']);
      expectNoCheckout(dir, requests);
    });
  }

  it('[AG-17] findings outside the scope only do not start the agent step', async () => {
    const { dir, base, requests, outcome, text } = await drive({
      files: { 'src/clean.ts': OTHER_SOURCE, ...lateFiles(1) },
      scope: ['src/clean.ts'],
    });
    expect([outcome.exitCode, requests, head(dir)]).toStrictEqual([0, [], base]);
    expect(text).not.toContain(CONFINEMENT);
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([0, 0, 0, 0], STRICT_ONLY));
  });

  it('[AG-18] without a git repository nothing is written and git is asked for', async () => {
    const dir = await makeProject(MIXED);
    const { harness, requests } = scriptedHarness();
    const outcome = await runAgent(dir, AGENT_ARGS, await agentHooks(harness));
    expect(outcome.lines.join('\n')).toContain('git is needed');
    expect([outcome.exitCode, requests]).toStrictEqual([2, []]);
    await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
  });

  it('[AG-20] [regression] the polish launcher keeps its default arguments', async () => {
    const { ports, execCalls } = fakeWorld();
    await launcherFor('codex', ports).fix({ batch: 'b', repo: '/repo', round: 1 });
    await launcherFor('claude-code', ports).fix({ batch: 'b', repo: '/repo', round: 1 });
    expect(execCalls.map((call) => call.args.slice(0, -1))).toStrictEqual([
      ['exec', '--full-auto'],
      ['-p', '--permission-mode', 'acceptEdits'],
    ]);
  });
});
