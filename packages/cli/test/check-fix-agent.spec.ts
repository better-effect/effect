import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { rm, symlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import { childCheck } from '../src/check/child-check.ts';
import type { CheckAgentHooks } from '../src/check/fix-agent.ts';
import type { CheckInteraction } from '../src/check/fix.ts';
import { nodeExec } from '../src/airlocks/node.ts';
import type { HarnessName, PolishHarness, PolishRequest } from '../src/polish.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import { fakeWorld } from './support/fake-ports.ts';
import {
  FIXTURE_TSCONFIG,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const AGENT_TEST_TIMEOUT_MS = 300_000;

const FIXTURE_GIT_CONFIG =
  '[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n[commit]\n\tgpgsign = false\n';

const AGENT_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const LATE_SOURCE = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";

const FIXED_SOURCE = 'export const later = 1;\n';

const DURATION_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

const NAPPED_SOURCE = DURATION_SOURCE.replace("'5 seconds'", '5_000');

const TEST_SOURCE = [
  "import { expect, it } from '@rstest/core';",
  "it('adds', () => {",
  '  expect(1 + 1).toEqual(2);',
  '});',
  '',
].join('\n');

const USER_SOURCE = 'export const user = 1;\n';

const USER_LATE = `${LATE_SOURCE}${USER_SOURCE}`;

const IGNORED_OUTPUT = 'node_modules/\nbe-check.jsonl\n';

const lateName = (n: number): string => `src/f${String(n).padStart(2, '0')}.ts`;

const userTextFor = (file: string): string => (file === lateName(1) ? USER_LATE : USER_SOURCE);

function lateFiles(count: number): Record<string, string> {
  const files: Record<string, string> = {};
  for (let n = 1; n <= count; n += 1) files[lateName(n)] = LATE_SOURCE;
  return files;
}

function git(dir: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
}

function commitAll(dir: string): void {
  git(dir, 'init', '-q', '-b', 'main');
  appendFileSync(join(dir, '.git', 'config'), FIXTURE_GIT_CONFIG);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
}

async function gitProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({
    'package.json': AGENT_PACKAGE,
    '.gitignore': IGNORED_OUTPUT,
    ...files,
  });
  commitAll(dir);
  return dir;
}

const head = (dir: string): string => git(dir, 'rev-parse', 'HEAD').trim();

const status = (dir: string): string => git(dir, 'status', '--porcelain');

const staged = (dir: string): string => git(dir, 'diff', '--cached');

const subjects = (dir: string): readonly string[] =>
  git(dir, 'log', '--reverse', '--format=%s').trim().split('\n');

const committedFiles = (dir: string, commit = 'HEAD'): readonly string[] =>
  git(dir, 'show', '--name-only', '--format=', commit).trim().split('\n');

async function pathWith(programs: readonly string[]): Promise<Readonly<Record<string, string>>> {
  const folder = await makeProject(Object.fromEntries(programs.map((name) => [name, ''])));
  return { PATH: folder };
}

const filesOfBatch = (batch: string): readonly string[] =>
  [...batch.matchAll(/^([^:\n]+\.ts):\d+: /gm)].map((match) => String(match[1]));

async function fixBatch(request: PolishRequest): Promise<void> {
  const files = filesOfBatch(request.batch).map((file) => [file, FIXED_SOURCE] as const);
  return writeTree(request.repo, Object.fromEntries(files));
}

interface ScriptedHarness {
  readonly harness: PolishHarness;
  readonly requests: PolishRequest[];
}

function scriptedHarness(
  act: (request: PolishRequest) => Promise<void> = fixBatch,
  name: HarnessName = 'claude-code',
): ScriptedHarness {
  const requests: PolishRequest[] = [];
  const harness: PolishHarness = {
    name,
    promptFile: 'built-in:scripted',
    promptHash: 'scripted',
    version: async () => Promise.resolve('1.0.0'),
    fix: async (request) => {
      requests.push(request);
      await act(request);
    },
  };
  return { harness, requests };
}

async function agentHooks(
  harness: PolishHarness,
  extra: CheckAgentHooks = {},
): Promise<CheckAgentHooks> {
  return { harness, env: await pathWith(['claude', 'codex']), ...extra };
}

async function runAgent(
  dir: string,
  args: readonly string[],
  hooks: CheckAgentHooks,
  ports: Ports = quickPorts,
): ReturnType<typeof runCheckCommand> {
  return runCheckCommand(args, await projectInfo(dir), ports, hooks);
}

const isCheckout = (cwd: string): boolean => basename(cwd).startsWith('.be-agent-');

function expectNoCheckout(dir: string, requests: readonly PolishRequest[] = []): void {
  const listed = git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm);
  expect(listed).toHaveLength(1);
  expect(requests.filter((request) => existsSync(request.repo))).toStrictEqual([]);
}

interface Process {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

function interceptingPorts(intercept: (call: Process) => Promise<ExecResult | undefined>): Ports {
  return {
    ...realPorts,
    exec: {
      run: async (command, args, cwd) => {
        if (args[0]?.endsWith('run-jscpd.js')) return NO_DUPLICATE_SCAN;
        return (await intercept({ command, args, cwd })) ?? nodeExec.run(command, args, cwd);
      },
    },
  };
}

const NO_DUPLICATE_SCAN: ExecResult = { code: 127, stdout: '', stderr: '' };

const quickPorts: Ports = interceptingPorts(async () => Promise.resolve(undefined));

function agentPrograms(): { readonly calls: Process[]; readonly ports: Ports } {
  const calls: Process[] = [];
  const ports = interceptingPorts(async (call) => {
    if (call.command !== 'claude' && call.command !== 'codex') return undefined;
    if (call.args[0] === '--version') return { code: 0, stdout: '1.0.0', stderr: '' };
    calls.push(call);
    await fixBatch({ batch: String(call.args.at(-1)), repo: call.cwd, round: calls.length });
    return { code: 0, stdout: '', stderr: '' };
  });
  return { calls, ports };
}

async function expectBytes(dir: string, expected: Readonly<Record<string, string>>): Promise<void> {
  for (const [file, text] of Object.entries(expected)) {
    expect(await readFileText(dir, file), join(dir, file)).toBe(text);
  }
}

function checkAfter(before: (cwd: string) => Promise<void> | void): typeof check {
  return async (project, options, ports, plugin) => {
    await before(project.cwd);
    return check(project, options, ports, plugin);
  };
}

const noProgressLine = (batch: number): string =>
  `check --fix: batch ${String(batch)} stopped: no progress; rolled back`;

const CONFINEMENT = 'edits an isolated checkout';

const STRICT_ONLY = 'strict';
const BOTH_PRESETS = 'migrate-from-effect+strict';

const dogfoodLine = (
  counts: readonly [number, number, number, number],
  presets: typeof STRICT_ONLY | typeof BOTH_PRESETS,
): string => {
  const [findings, byTool, byAgent, left] = counts.map(String);
  return `check --fix: DOGFOOD findings=${String(findings)} fixed-by-tool=${String(byTool)} fixed-by-agent-step=${String(byAgent)} left=${String(left)} presets=${presets}`;
};

const AGENT_ARGS: readonly string[] = Object.freeze(['--fix', '--yes', '--agent=claude']);

interface Setup {
  readonly files?: Readonly<Record<string, string>>;
  readonly act?: (request: PolishRequest, dir: string) => Promise<void>;
  readonly scope?: readonly string[];
  readonly hooks?: (dir: string, requests: readonly PolishRequest[]) => CheckAgentHooks;
  readonly ports?: (dir: string) => Ports;
  readonly prepare?: (dir: string) => Promise<void>;
}

async function drive(setup: Setup = {}) {
  const dir = await gitProject(setup.files ?? lateFiles(1));
  await setup.prepare?.(dir);
  const base = head(dir);
  const act = setup.act ?? fixBatch;
  const { harness, requests } = scriptedHarness(async (request) => act(request, dir));
  const hooks = await agentHooks(harness, setup.hooks?.(dir, requests));
  const args = [...AGENT_ARGS, ...(setup.scope ?? [])];
  const outcome = await runAgent(dir, args, hooks, setup.ports?.(dir));
  return { dir, base, requests, outcome, text: outcome.lines.join('\n') };
}

const idle = async (): Promise<void> => Promise.resolve();

const OTHER_SOURCE = 'export const other = 1;\n';
const OUTSIDE_FILE = 'src/outside.ts';
const OUTSIDE_SOURCE = [
  "import { op } from '@better-effect/core';",
  'interface Db { read(): Promise<string> }',
  'interface Clock { now(): number }',
  "export const stamp = op<{ deps: { db: Db; clock: Clock } }>('stamp')(async ({ deps }) => {",
  '  return (await deps.db.read()).length;',
  '});',
  '',
].join('\n');
const TEST_FILE = 'test/a.spec.ts';
const WEAKENED = TEST_SOURCE.replace('toEqual(2)', 'toBeTruthy()');
const FENCED = { ...lateFiles(1), 'src/other.ts': OTHER_SOURCE, [TEST_FILE]: TEST_SOURCE };
const MIXED = { 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) };
const BETWEEN_LINE = 'check --fix: the working tree changed between batches; stopped';
const CHECKED_LINE =
  'check --fix: the working tree changed while batch 1 was checked; the batch was not applied';

const duringLine = (batch: number): string =>
  `check --fix: the working tree changed during batch ${String(batch)}; the batch was not applied`;

const batchSubject = (batch: number, before: number, after: number): string =>
  `check --fix agent batch ${String(batch)}: ${String(before)} to ${String(after)} findings`;

const AIRLOCK_RULE = '@better-effect/airlock-at-edges';
const AIRLOCK_FILE = 'src/a.spec.ts';
const SPEC_CONFIG = 'tsconfig.spec.json';
const KERNEL_HELPER = 'packages/kernel/test/support/classifying-airlock.ts';
const HELPER_SOURCE = 'export const classifyingAirlock = 0;\n';
const HELPER_CHANGED = 'export const classifyingAirlock = 1;\n';
const SPEC_BASE = JSON.stringify({ extends: './tsconfig.json' });
const SPEC_REFERENCED = JSON.stringify({
  extends: './tsconfig.json',
  references: [{ path: 'packages/kernel/tsconfig.spec.json' }],
});

const AIRLOCK_SOURCE = [
  "import { airlock } from '@better-effect/core';",
  'declare const classify: (thrown: unknown) => Error;',
  'export const subject = airlock({ classify });',
  '',
].join('\n');

const AIRLOCK_AND_LATE = [
  "import { airlock } from '@better-effect/core';",
  "import { Schedule } from 'effect/Schedule';",
  'declare const classify: (thrown: unknown) => Error;',
  'export const subject = airlock({ classify });',
  'export const later = Schedule;',
  '',
].join('\n');

const AIRLOCK_FIXED = 'export const subject = 1;\n';

const AIRLOCK_FILES: Readonly<Record<string, string>> = {
  [AIRLOCK_FILE]: AIRLOCK_SOURCE,
  [SPEC_CONFIG]: SPEC_BASE,
  [KERNEL_HELPER]: HELPER_SOURCE,
};

afterAll(cleanupProjects);

function asking(answer: string, interactive = true): [string[], CheckInteraction] {
  const questions: string[] = [];
  const ask = async (question: string): Promise<string> => {
    questions.push(question);
    return Promise.resolve(answer);
  };
  return [questions, { interactive, ask }];
}

function commitInCheckout(request: PolishRequest): void {
  git(request.repo, 'add', '-A');
  git(request.repo, 'commit', '-q', '-m', 'harness commit');
}

const twoDurations = {
  'src/one/a.ts': DURATION_SOURCE,
  'src/one/deep/c.ts': DURATION_SOURCE,
  'src/two/b.ts': DURATION_SOURCE,
};

describe('check --fix with a scope', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  const ag05Cases: readonly [string, readonly string[], readonly [string, string, string]][] = [
    ['inside a file', ['src/one/a.ts'], [NAPPED_SOURCE, DURATION_SOURCE, DURATION_SOURCE]],
    ['inside a folder', ['src/one'], [NAPPED_SOURCE, NAPPED_SOURCE, DURATION_SOURCE]],
  ];

  for (const [title, scope, [a, c, b]] of ag05Cases) {
    it(`[AG-05] step 1 writes only ${title}`, async () => {
      const dir = await makeProject(twoDurations);
      await runAgent(dir, ['--fix', '--yes', ...scope], {});
      await expectBytes(dir, { 'src/one/a.ts': a, 'src/one/deep/c.ts': c, 'src/two/b.ts': b });
    });
  }

  it('[AG-05] [regression] without file arguments step 1 covers the project', async () => {
    const dir = await makeProject(twoDurations);
    await runAgent(dir, ['--fix', '--yes'], {});
    await expectBytes(dir, { 'src/one/a.ts': NAPPED_SOURCE, 'src/two/b.ts': NAPPED_SOURCE });
  });
});

describe('check --fix: when the agent step runs', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  const ag06Cases: readonly [string, readonly string[], Record<string, string>, number][] = [
    ['claude', [], MIXED, 1],
    ['codex', ['claude'], lateFiles(1), 1],
    ['claude', ['codex'], { 'src/a.ts': DURATION_SOURCE }, 0],
  ];

  for (const [agent, installed, files, exitCode] of ag06Cases) {
    it(`[AG-06] ${agent} that is not installed leaves step 1 only (installed ${JSON.stringify(installed)})`, async () => {
      const dir = await gitProject(files);
      const base = head(dir);
      const { harness, requests } = scriptedHarness();
      const env = await pathWith(installed);
      const args = ['--fix', '--yes', `--agent=${agent}`];
      const outcome = await runAgent(dir, args, { harness, env });
      expect(outcome.lines).toContain(
        `check --fix: agent ${agent} (${agent}) not found in PATH; only step 1 ran`,
      );
      expect(outcome.lines.join('\n')).not.toContain(CONFINEMENT);
      expect([outcome.exitCode, requests, head(dir)]).toStrictEqual([exitCode, [], base]);
    });
  }

  it('[AG-07] the question lists the installed agents and the answer codex runs codex', async () => {
    const dir = await gitProject(lateFiles(1));
    const [questions, interaction] = asking('codex');
    const { calls, ports } = agentPrograms();
    const env = await pathWith(['claude', 'codex']);
    const outcome = await runAgent(dir, ['--fix'], { env, interaction }, ports);
    expect(questions).toHaveLength(1);
    for (const choice of ['claude', 'codex', 'none']) expect(questions[0]).toContain(choice);
    expect(calls.map((call) => call.command)).toStrictEqual(['codex']);
    expect(outcome.exitCode).toBe(0);
  });

  for (const answer of ['none', 'maybe', '']) {
    it(`[AG-07] the answer "${answer}" runs step 1 only`, async () => {
      const dir = await gitProject(MIXED);
      const base = head(dir);
      const [questions, interaction] = asking(answer);
      const { harness, requests } = scriptedHarness();
      const hooks = await agentHooks(harness, { interaction });
      const outcome = await runAgent(dir, ['--fix', '--yes'], hooks);
      expect(questions).toHaveLength(1);
      expect([outcome.exitCode, requests, head(dir)]).toStrictEqual([1, [], base]);
      await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE });
    });
  }

  const ag07Cases: readonly [string, boolean, readonly string[]][] = [
    ['without a terminal', false, ['claude', 'codex']],
    ['with no agent installed', true, []],
  ];

  for (const [title, interactive, installed] of ag07Cases) {
    it(`[AG-07] [regression] ${title} no question is asked`, async () => {
      const dir = await gitProject(lateFiles(1));
      const [questions, interaction] = asking('claude', interactive);
      const { harness, requests } = scriptedHarness();
      const env = await pathWith(installed);
      const outcome = await runAgent(dir, ['--fix'], { harness, interaction, env });
      expect([outcome.exitCode, questions, requests]).toStrictEqual([1, [], []]);
    });
  }

  const ag08Cases: readonly [string, string, boolean][] = [
    ['a modified file', 'src/other.ts', false],
    ['an untracked file', 'src/new.ts', false],
    ['a staged file', 'src/other.ts', true],
  ];

  for (const [title, file, stage] of ag08Cases) {
    it(`[AG-08] ${title} stops the run before anything is written`, async () => {
      let before = '';
      const { dir, base, requests, outcome, text } = await drive({
        files: { 'src/a.ts': DURATION_SOURCE, 'src/other.ts': OTHER_SOURCE },
        prepare: async (root) => {
          await writeTree(root, { [file]: USER_SOURCE });
          if (stage) git(root, 'add', file);
          before = status(root);
        },
      });
      expect(text).toContain('commit or stash');
      expect(text).toContain('rolls back with git');
      expect([outcome.exitCode, requests, head(dir), status(dir)]).toStrictEqual([
        2,
        [],
        base,
        before,
      ]);
      await expectBytes(dir, { 'src/a.ts': DURATION_SOURCE });
    });
  }

  it('[AG-08] an untracked be-check.jsonl is refused with how to clear it', async () => {
    const { dir, requests, outcome, text } = await drive({
      files: { '.gitignore': 'node_modules/\n', ...lateFiles(1) },
      prepare: async (root) => writeTree(root, { 'be-check.jsonl': '{}\n' }),
    });
    for (const part of ['be-check.jsonl', '.gitignore', 'remove']) expect(text).toContain(part);
    expect([outcome.exitCode, requests]).toStrictEqual([2, []]);
    await expectBytes(dir, { 'be-check.jsonl': '{}\n' });
  });

  it('[AG-08] a dirty tree is fine when the answer chooses no agent', async () => {
    const dir = await gitProject(MIXED);
    await writeTree(dir, { 'src/new.ts': USER_SOURCE });
    const [questions, interaction] = asking('none');
    const hooks = await agentHooks(scriptedHarness().harness, { interaction });
    const outcome = await runAgent(dir, ['--fix', '--yes'], hooks);
    expect([outcome.exitCode, questions.length]).toStrictEqual([1, 1]);
    await expectBytes(dir, { 'src/a.ts': NAPPED_SOURCE, 'src/new.ts': USER_SOURCE });
  });

  it('[AG-09] when step 1 leaves nothing it is committed and the agent is not called', async () => {
    const files = { 'src/a.ts': DURATION_SOURCE };
    const { dir, base, requests, outcome, text } = await drive({ files });
    expect([outcome.exitCode, requests, status(dir)]).toStrictEqual([0, [], '']);
    expect(git(dir, 'rev-parse', 'HEAD~1').trim()).toBe(base);
    expect(committedFiles(dir)).toStrictEqual(['src/a.ts']);
    expect(text).not.toContain(CONFINEMENT);
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([1, 1, 0, 0], STRICT_ONLY));
  });
});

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
    expect(outcome.lines).toContain(noProgressLine(1));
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

  it('[CC-02] the loop commits a batch when every check runs as a child process', async () => {
    const children: Process[] = [];
    const { dir, outcome } = await drive({
      hooks: () => ({ check: childCheck }),
      ports: () =>
        interceptingPorts(async (call) => {
          if (!call.args.includes('--format=json')) return undefined;
          children.push(call);
          const result = await check(
            await projectInfo(call.cwd),
            { strict: call.args.includes('--strict'), json: true },
            quickPorts,
          );
          return { code: result.exitCode, stdout: JSON.stringify(result.findings), stderr: '' };
        }),
    });
    expect([outcome.exitCode, status(dir)]).toStrictEqual([0, '']);
    expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
    expect(children.length).toBeGreaterThanOrEqual(3);
    expect(new Set(children.map((call) => call.command))).toStrictEqual(
      new Set([process.execPath]),
    );
  });

  it('[CC-03] the loop stops without a commit when the child check fails', async () => {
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

  const ag12Cases: readonly [string, (request: PolishRequest) => Promise<void>][] = [
    ['changes nothing', idle],
    ['adds a finding', async (request) => writeTree(request.repo, { 'src/extra.ts': LATE_SOURCE })],
  ];

  for (const [title, act] of ag12Cases) {
    it(`[AG-12] a batch that ${title} never reaches the tree and stops the loop`, async () => {
      const { dir, base, requests, outcome } = await drive({ act });
      expect(outcome.lines).toContain(noProgressLine(1));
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
    expect(outcome.lines).toContain(noProgressLine(2));
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([2, 0, 1, 1], BOTH_PRESETS));
    expect([outcome.exitCode, requests.length]).toStrictEqual([1, 2]);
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

describe('check --fix: what a batch may bring back', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  const ag23Cases: readonly [string, Record<string, string>, readonly string[], string][] = [
    [
      'a file outside the scope',
      { 'src/other.ts': USER_SOURCE },
      [lateName(1)],
      'outside the scope: src/other.ts',
    ],
    ['a weakened test', { [TEST_FILE]: WEAKENED }, [], `fence violated: ${TEST_FILE}`],
  ];

  for (const [title, edit, scope, reason] of ag23Cases) {
    it(`[AG-23] a harness that commits ${title} is still seen`, async () => {
      const { dir, base, text } = await drive({
        files: FENCED,
        scope,
        act: async (request) => {
          await fixBatch(request);
          await writeTree(request.repo, edit);
          commitInCheckout(request);
        },
      });
      expect(text).toContain(reason);
      expect([head(dir), status(dir)]).toStrictEqual([base, '']);
    });
  }

  it('[AG-23] a good edit that the harness committed is published as one commit', async () => {
    const { dir, base, outcome } = await drive({
      act: async (request) => {
        await fixBatch(request);
        commitInCheckout(request);
      },
    });
    expect([outcome.exitCode, subjects(dir)]).toStrictEqual([0, ['base', batchSubject(1, 1, 0)]]);
    expect(git(dir, 'rev-parse', 'HEAD^@').trim()).toBe(base);
    await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
  });

  it('[AG-24] a batch that turns a file into a link out of the project is dropped', async () => {
    const outside = await makeProject({ 'out.ts': FIXED_SOURCE });
    const { dir, base, outcome, text } = await drive({
      act: async (request) => {
        await rm(join(request.repo, lateName(1)));
        await symlink(join(outside, 'out.ts'), join(request.repo, lateName(1)));
      },
    });
    const refusedLink = outcome.lines.some(
      (line) =>
        line.includes('batch 1') &&
        line.includes(lateName(1)) &&
        /outside (?:the )?project|symlink|symbolic link/i.test(line),
    );
    expect(refusedLink, text).toBe(true);
    expect(text).not.toContain(noProgressLine(1));
    expect([outcome.exitCode, head(dir), status(dir), staged(dir)]).toStrictEqual([
      1,
      base,
      '',
      '',
    ]);
    await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
    await expectBytes(outside, { 'out.ts': FIXED_SOURCE });

    const control = await drive();
    expect(control.outcome.exitCode).toBe(0);
    expect(subjects(control.dir)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
    await expectBytes(control.dir, { [lateName(1)]: FIXED_SOURCE });
  });

  it('[AG-37] a batch that changes the project config and the kernel helper is kept', async () => {
    const { dir, requests, outcome } = await drive({
      files: AIRLOCK_FILES,
      scope: [AIRLOCK_FILE],
      act: async (request) =>
        writeTree(request.repo, {
          [AIRLOCK_FILE]: AIRLOCK_FIXED,
          [SPEC_CONFIG]: SPEC_REFERENCED,
          [KERNEL_HELPER]: HELPER_CHANGED,
        }),
    });
    expect(outcome.lines).toContain(
      `check --fix: this batch may also change: ${KERNEL_HELPER}, ${SPEC_CONFIG}`,
    );
    expect(outcome.lines).toContain(dogfoodLine([1, 0, 1, 0], STRICT_ONLY));
    expect([outcome.exitCode, requests.length, subjects(dir)]).toStrictEqual([
      0,
      1,
      ['base', batchSubject(1, 1, 0)],
    ]);
    expect(committedFiles(dir).toSorted()).toStrictEqual([
      KERNEL_HELPER,
      AIRLOCK_FILE,
      SPEC_CONFIG,
    ]);
    await expectBytes(dir, { [SPEC_CONFIG]: SPEC_REFERENCED, [KERNEL_HELPER]: HELPER_CHANGED });
  });

  it('[AG-38] a companion that is missing is named and the other findings still run', async () => {
    const { [SPEC_CONFIG]: absent, ...files } = AIRLOCK_FILES;
    expect(absent).toBeDefined();
    let calls = 0;
    const { dir, requests, outcome } = await drive({
      files: { ...files, [AIRLOCK_FILE]: AIRLOCK_AND_LATE },
      scope: [AIRLOCK_FILE],
      act: async (request) => {
        calls += 1;
        if (calls === 1) {
          await writeTree(request.repo, { [AIRLOCK_FILE]: AIRLOCK_FIXED, [SPEC_CONFIG]: '{}\n' });
          return;
        }
        await writeTree(request.repo, { [AIRLOCK_FILE]: AIRLOCK_SOURCE });
      },
    });
    expect(outcome.lines).toContain(
      `check --fix: batch 1 stopped: outside the scope: ${SPEC_CONFIG} (needed by ${AIRLOCK_RULE})`,
    );
    expect(requests).toHaveLength(2);
    expect(requests[0]?.batch).toContain(`${AIRLOCK_FILE}:4: `);
    expect(requests[1]?.batch).toContain(`${AIRLOCK_FILE}:2: `);
    expect(requests[1]?.batch).not.toContain(`${AIRLOCK_FILE}:4: `);
    expect(outcome.lines).toContain(dogfoodLine([2, 0, 1, 1], STRICT_ONLY));
    expect(subjects(dir)).toStrictEqual(['base', batchSubject(2, 2, 1)]);
    expect(existsSync(join(dir, SPEC_CONFIG))).toBe(false);
    await expectBytes(dir, { [AIRLOCK_FILE]: AIRLOCK_SOURCE });
  });
});

async function commitUserNotes(root: string): Promise<string> {
  await writeTree(root, { 'src/notes.ts': USER_SOURCE });
  git(root, 'add', '--', 'src/notes.ts');
  git(root, 'commit', '-q', '-m', 'user notes');
  expect([status(root), staged(root)]).toStrictEqual(['', '']);
  return head(root);
}

function recordPublication(commands: string[]): Ports {
  return interceptingPorts(async (call) => {
    const [verb] = call.args;
    if (
      call.command === 'git' &&
      (verb === 'commit-tree' || verb === 'read-tree' || verb === 'update-ref')
    ) {
      commands.push(verb);
    }
    return Promise.resolve(undefined);
  });
}

describe(
  'check --fix: a tree that changes under the loop',
  { timeout: AGENT_TEST_TIMEOUT_MS },
  () => {
    it('[AG-25] an edit between two batches stops the loop and is left alone', async () => {
      const { dir, requests, outcome } = await drive({
        files: lateFiles(11),
        hooks: (root) => {
          const base = head(root);
          return {
            check: checkAfter(async (cwd) => {
              if (!isCheckout(cwd) && head(root) !== base) {
                await writeTree(root, { 'src/notes.ts': USER_SOURCE });
              }
            }),
          };
        },
      });
      expect(outcome.lines).toContain(BETWEEN_LINE);
      expect([requests.length, status(dir)]).toStrictEqual([1, '?? src/notes.ts\n']);
      expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 11, 1)]);
      await expectBytes(dir, { 'src/notes.ts': USER_SOURCE });
    });

    it('[AG-27] a harness that writes into the live project loses its batch', async () => {
      const { dir, base, requests, outcome } = await drive({
        act: async (_request, root) => writeTree(root, { 'be-sentinel.txt': 'sentinel\n' }),
      });
      expect(outcome.lines).toContain(duringLine(1));
      expect([outcome.exitCode, head(dir), staged(dir)]).toStrictEqual([1, base, '']);
      expect(status(dir)).toBe('?? be-sentinel.txt\n');
      await expectBytes(dir, { 'be-sentinel.txt': 'sentinel\n', [lateName(1)]: LATE_SOURCE });
      expectNoCheckout(dir, requests);
    });

    const ag27Cases: readonly [string, (request: PolishRequest) => Promise<void>][] = [
      ['accepted', fixBatch],
      ['rejected', idle],
    ];

    for (const [title, act] of ag27Cases) {
      it(`[AG-27] a user edit while the harness runs drops a would-be ${title} batch`, async () => {
        const { dir, base, outcome } = await drive({
          act: async (request, root) => {
            await act(request);
            await writeTree(root, { 'src/user.ts': USER_SOURCE });
          },
        });
        expect(outcome.lines).toContain(duringLine(1));
        expect([head(dir), status(dir)]).toStrictEqual([base, '?? src/user.ts\n']);
        await expectBytes(dir, { 'src/user.ts': USER_SOURCE, [lateName(1)]: LATE_SOURCE });
      });
    }

    it('[AG-27] an edit during the second batch keeps the first batch commit', async () => {
      const { dir, outcome } = await drive({
        files: lateFiles(11),
        act: async (request, root) => {
          await fixBatch(request);
          if (request.round === 2) await writeTree(root, { 'src/user.ts': USER_SOURCE });
        },
      });
      expect(outcome.lines).toContain(duringLine(2));
      expect(subjects(dir)).toStrictEqual(['base', batchSubject(1, 11, 1)]);
      await expectBytes(dir, { 'src/user.ts': USER_SOURCE, [lateName(11)]: LATE_SOURCE });
    });

    it('[AG-27] a clean user commit during the harness drops the batch', async () => {
      let userHead: string | undefined;
      const publishingCommands: string[] = [];
      const { dir, base, outcome } = await drive({
        act: async (request, root) => {
          await fixBatch(request);
          userHead = await commitUserNotes(root);
        },
        ports: () => recordPublication(publishingCommands),
      });
      expect(outcome.lines).toContain(duringLine(1));
      expect(head(dir)).toBe(userHead);
      expect(git(dir, 'rev-parse', 'HEAD^').trim()).toBe(base);
      expect([outcome.exitCode, status(dir), staged(dir), publishingCommands]).toStrictEqual([
        1,
        '',
        '',
        [],
      ]);
      await expectBytes(dir, { 'src/notes.ts': USER_SOURCE, [lateName(1)]: LATE_SOURCE });
    });

    async function changedWhileChecked(file: string, stage: boolean, act = fixBatch) {
      let seen: readonly string[] | undefined;
      const run = await drive({
        files: { ...lateFiles(1), 'src/other.ts': OTHER_SOURCE },
        act,
        hooks: (root, requests) => ({
          check: checkAfter(async (cwd) => {
            if (!isCheckout(cwd) || requests.length === 0 || seen !== undefined) return;
            await writeTree(root, { [file]: userTextFor(file) });
            if (stage) git(root, 'add', file);
            seen = [status(root), staged(root)];
          }),
        }),
      });
      expect([status(run.dir), staged(run.dir)]).toStrictEqual(seen);
      expect(head(run.dir)).toBe(run.base);
      await expectBytes(run.dir, { [file]: userTextFor(file) });
      expectNoCheckout(run.dir, run.requests);
      return run.outcome;
    }

    const ag29Cases: readonly [string, string, boolean][] = [
      ['an edit to a file the batch changes', lateName(1), false],
      ['an unstaged edit to another file', 'src/other.ts', false],
      ['a staged edit to another file', 'src/other.ts', true],
      ['a new untracked file', 'src/new.ts', false],
    ];

    for (const [title, file, stage] of ag29Cases) {
      it(`[AG-29] ${title} made during the check drops an accepted batch`, async () => {
        const outcome = await changedWhileChecked(file, stage);
        expect(outcome.lines).toContain(CHECKED_LINE);
        expect(outcome.exitCode).toBe(1);
      });
    }

    it('[AG-29] an edit made during the check of a useless batch is left alone', async () => {
      const outcome = await changedWhileChecked(lateName(1), false, idle);
      expect(outcome.lines).toContain(noProgressLine(1));
    });

    it('[AG-29] a clean user commit during checkout validation drops the batch', async () => {
      let userHead: string | undefined;
      const publishingCommands: string[] = [];
      const { dir, base, outcome } = await drive({
        hooks: (root, requests) => ({
          check: checkAfter(async (cwd) => {
            if (isCheckout(cwd) && requests.length > 0 && userHead === undefined) {
              userHead = await commitUserNotes(root);
            }
          }),
        }),
        ports: () => recordPublication(publishingCommands),
      });
      expect(outcome.lines).toContain(CHECKED_LINE);
      expect(head(dir)).toBe(userHead);
      expect(git(dir, 'rev-parse', 'HEAD^').trim()).toBe(base);
      expect([outcome.exitCode, status(dir), staged(dir), publishingCommands]).toStrictEqual([
        1,
        '',
        '',
        [],
      ]);
      await expectBytes(dir, { 'src/notes.ts': USER_SOURCE, [lateName(1)]: LATE_SOURCE });
    });
  },
);

describe('check --fix: the agent and the output', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  it('[AG-28] the output of the whole project comes before the counts of the scope', async () => {
    const { dir, outcome } = await drive({
      files: { ...lateFiles(1), [OUTSIDE_FILE]: OUTSIDE_SOURCE },
      scope: [lateName(1)],
    });
    const at = (part: string): number => outcome.lines.findIndex((line) => line.includes(part));
    const outside = at(`${OUTSIDE_FILE}:4: `);
    const summary = at('1 errors, 1 warnings, 0 autofixable.');
    expect(at(CONFINEMENT)).toBeGreaterThanOrEqual(0);
    expect(outside).toBeGreaterThan(at(CONFINEMENT));
    expect(summary).toBeGreaterThan(outside);
    expect(outcome.lines.slice(summary + 1)).toStrictEqual([
      dogfoodLine([1, 0, 1, 0], STRICT_ONLY),
    ]);
    expect(outcome.exitCode).toBe(0);
    await expectBytes(dir, { [OUTSIDE_FILE]: OUTSIDE_SOURCE });
  });

  for (const [agent, flags] of [
    ['claude', ['-p', '--permission-mode', 'acceptEdits']],
    ['codex', ['exec', '--sandbox', 'workspace-write']],
  ] as const) {
    it(`[AG-30] ${agent} starts with its confinement flags in the checkout`, async () => {
      const dir = await gitProject(lateFiles(1));
      const { calls, ports } = agentPrograms();
      const env = await pathWith(['claude', 'codex']);
      const outcome = await runAgent(dir, ['--fix', '--yes', `--agent=${agent}`], { env }, ports);
      const started = calls.map((call) => [call.command, ...call.args.slice(0, -1)]);
      expect(started).toStrictEqual([[agent, ...flags]]);
      expect(calls[0]?.args.at(-1)).toContain(lateName(1));
      expect(calls.map((call) => isCheckout(call.cwd) && call.cwd !== dir)).toStrictEqual([true]);
      expect(outcome.exitCode).toBe(0);
    });
  }

  for (const [agent, name, flags] of [
    ['claude', 'claude-code', '--permission-mode acceptEdits'],
    ['codex', 'codex', '--sandbox workspace-write'],
  ] as const) {
    it(`[AG-31] ${agent} is announced once with its sandbox`, async () => {
      const dir = await gitProject(lateFiles(11));
      const hooks = await agentHooks(scriptedHarness(fixBatch, name).harness);
      const outcome = await runAgent(dir, ['--fix', '--yes', `--agent=${agent}`], hooks);
      expect(outcome.lines.filter((line) => line.includes(CONFINEMENT))).toStrictEqual([
        `check --fix: ${agent} ${CONFINEMENT} under its own sandbox (${flags}); better-effect commits only a verified change`,
      ]);
    });
  }

  it('[AG-36] a folder below the root of its repository is refused', async () => {
    const root = await makeProject({
      '.gitignore': IGNORED_OUTPUT,
      'pkg/tsconfig.json': FIXTURE_TSCONFIG,
      'pkg/src/a.ts': DURATION_SOURCE,
    });
    commitAll(root);
    const base = head(root);
    const { harness, requests } = scriptedHarness();
    const outcome = await runAgent(join(root, 'pkg'), AGENT_ARGS, await agentHooks(harness));
    expect(outcome.lines.join('\n')).toMatch(
      /check --fix: the agent step runs from the root of the git repository, not from pkg\/?; run it there and name the files/,
    );
    expect([outcome.exitCode, requests, head(root), status(root)]).toStrictEqual([2, [], base, '']);
    await expectBytes(root, { 'pkg/src/a.ts': DURATION_SOURCE });
    expectNoCheckout(root);
  });
});
