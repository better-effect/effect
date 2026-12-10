import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import type { CheckAgentHooks } from '../src/check/fix-agent.ts';
import type { PolishHarness, PolishRequest } from '../src/polish.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const FIXTURE_GIT_CONFIG =
  '[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n[commit]\n\tgpgsign = false\n';

const AGENT_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const LATE_SOURCE = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";

const FIXED_SOURCE = 'export const later = 1;\n';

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

const filesOfBatch = (batch: string): readonly string[] =>
  [...batch.matchAll(/^([^:\n]+\.ts):\d+: /gm)].map((match) => String(match[1]));

async function fixBatch(request: PolishRequest): Promise<void> {
  const files = filesOfBatch(request.batch).map((file) => [file, FIXED_SOURCE] as const);
  return writeTree(request.repo, Object.fromEntries(files));
}

function expectNoCheckout(dir: string, requests: readonly PolishRequest[] = []): void {
  const listed = git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm);
  expect(listed).toHaveLength(1);
  expect(requests.filter((request) => existsSync(request.repo))).toStrictEqual([]);
}

async function expectBytes(dir: string, expected: Readonly<Record<string, string>>): Promise<void> {
  for (const [file, text] of Object.entries(expected)) {
    expect(await readFileText(dir, file), join(dir, file)).toBe(text);
  }
}

const noProgressLine = (batch: number): string =>
  `check --fix: batch ${String(batch)} stopped: no progress; rolled back`;

const isCheckout = (cwd: string): boolean => basename(cwd).startsWith('.be-agent-');

interface ExecCall {
  readonly command: string;
  readonly args: readonly string[];
}

const NO_DUPLICATE_SCAN: ExecResult = { code: 127, stdout: '', stderr: '' };

function interceptingPorts(intercept: (call: ExecCall) => Promise<ExecResult | undefined>): Ports {
  return {
    ...realPorts,
    exec: {
      run: async (command, args, cwd) => {
        if (args[0]?.endsWith('run-jscpd.js')) return NO_DUPLICATE_SCAN;
        return (await intercept({ command, args })) ?? realPorts.exec.run(command, args, cwd);
      },
    },
  };
}

interface PublicationFixture {
  readonly files?: Readonly<Record<string, string>>;
  readonly act?: (request: PolishRequest) => Promise<void>;
  readonly hooks?: (dir: string) => CheckAgentHooks;
  readonly ports?: (dir: string) => Ports;
  readonly prepare?: (dir: string) => Promise<void>;
}

async function drive(fixture: PublicationFixture) {
  const dir = await gitProject(fixture.files ?? lateFiles(1));
  await fixture.prepare?.(dir);
  const base = head(dir);
  const requests: PolishRequest[] = [];
  const fix = fixture.act ?? fixBatch;
  const harness: PolishHarness = {
    name: 'claude-code',
    promptFile: 'built-in:publish',
    promptHash: 'publish',
    version: async () => Promise.resolve('1.0.0'),
    fix: async (request) => {
      requests.push(request);
      await fix(request);
    },
  };
  const env = { PATH: await makeProject({ claude: '' }) };
  const ports = fixture.ports?.(dir) ?? interceptingPorts(async () => Promise.resolve(undefined));
  const outcome = await runCheckCommand(
    ['--fix', '--yes', '--agent=claude'],
    await projectInfo(dir),
    ports,
    { harness, env, ...fixture.hooks?.(dir) },
  );
  return { dir, base, requests, outcome };
}

const idle = async (): Promise<void> => Promise.resolve();

const FILES = { ...lateFiles(1), 'src/other.ts': 'export const other = 1;\n' };
const SUBJECT = 'check --fix agent batch 1: 1 to 0 findings';
const REFUSED: ExecResult = { code: 128, stdout: '', stderr: 'fatal: boom\nhint: more\n' };
const COULD_NOT_APPLY = /^check --fix: could not apply batch 1: .+; the batch was not applied$/;
const MARKER = 'node_modules/marker/index.js';
const MARKER_SOURCE = 'export const marker = 1;\n';

const failureLine = (start: string, end: string): string =>
  `check --fix: ${start}: fatal: boom; ${end}`;

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });

afterAll(cleanupProjects);

type Step = (dir: string) => Promise<ExecResult | undefined>;

const atGit =
  (command: string, ...steps: readonly Step[]) =>
  (dir: string): Ports => {
    let seen = 0;
    return interceptingPorts(async (call) => {
      if (call.command !== 'git' || call.args[0] !== command) return undefined;
      const step = steps[seen];
      seen += 1;
      return step?.(dir);
    });
  };

const passing: Step = async () => Promise.resolve(undefined);

const failing: Step = async () => Promise.resolve(REFUSED);

const editing =
  (file: string, stage: boolean, then: Step = passing): Step =>
  async (dir) => {
    await writeTree(dir, { [file]: userTextFor(file) });
    if (stage) git(dir, 'add', file);
    return then(dir);
  };

describe('check --fix: publishing a batch beside user changes', () => {
  for (const command of ['read-tree', 'update-ref']) {
    it(`[AG-32] a file staged just before git ${command} stays staged and out of the batch commit`, async () => {
      const { dir, requests, outcome } = await drive({
        files: FILES,
        ports: atGit(command, editing('src/other.ts', true)),
      });
      expect([outcome.exitCode, subjects(dir)]).toStrictEqual([0, ['base', SUBJECT]]);
      expect(committedFiles(dir)).toStrictEqual([lateName(1)]);
      expect(status(dir)).toBe('M  src/other.ts\n');
      await expectBytes(dir, { 'src/other.ts': USER_SOURCE, [lateName(1)]: FIXED_SOURCE });
      expectNoCheckout(dir, requests);
    });
  }

  const refusedCases: readonly (readonly [
    string,
    string,
    boolean,
    (request: PolishRequest) => Promise<void>,
  ])[] = [
    ['a staged edit to a file of the batch', lateName(1), true, fixBatch],
    [
      'an untracked file where the batch adds one',
      'src/added.ts',
      false,
      async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, { 'src/added.ts': 'export const added = 1;\n' });
      },
    ],
  ];

  for (const [title, file, stage, act] of refusedCases) {
    it(`[AG-32] ${title} makes git refuse the batch`, async () => {
      let seen: readonly string[] = [];
      const record: Step = async (root) => {
        seen = [status(root), staged(root)];
        return Promise.resolve(undefined);
      };
      const { dir, base, requests, outcome } = await drive({
        files: FILES,
        act,
        ports: atGit('read-tree', editing(file, stage, record)),
      });
      expect(outcome.lines.filter((line) => COULD_NOT_APPLY.test(line))).toHaveLength(1);
      expect([outcome.exitCode, head(dir), status(dir), staged(dir)]).toStrictEqual([
        1,
        base,
        ...seen,
      ]);
      await expectBytes(dir, { [file]: userTextFor(file) });
      expectNoCheckout(dir, requests);
    });
  }
});

describe('check --fix: a publication command that fails', () => {
  for (const [command, start] of [
    ['commit-tree', 'could not apply batch 1'],
    ['update-ref', 'could not commit batch 1'],
  ] as const) {
    it(`[AG-33] a failed git ${command} leaves the tree at its start`, async () => {
      const ports = atGit(command, failing);
      const { dir, base, requests, outcome } = await drive({ files: FILES, ports });
      expect(outcome.lines).toContain(failureLine(start, 'the batch was not applied'));
      expect([outcome.exitCode, head(dir), status(dir), staged(dir)]).toStrictEqual([
        1,
        base,
        '',
        '',
      ]);
      await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
      expectNoCheckout(dir, requests);
    });
  }

  it('[AG-33] a restore that git refuses is not forced', async () => {
    const ports = atGit('update-ref', editing(lateName(1), false, failing));
    const { dir, base, requests, outcome } = await drive({ files: FILES, ports });
    expect(outcome.lines).toContain(
      failureLine('batch 1 is in the working tree but not committed', 'see git status'),
    );
    expect([outcome.exitCode, head(dir)]).toStrictEqual([1, base]);
    await expectBytes(dir, { [lateName(1)]: USER_LATE });
    expectNoCheckout(dir, requests);
  });
});

function staleLiveCheck(dir: string): typeof check {
  const base = head(dir);
  let first: CheckResult | undefined;
  return async (project, options, ports, plugin) => {
    const result = await check(project, options, ports, plugin);
    if (isCheckout(project.cwd)) return result;
    if (head(dir) !== base) return first ?? result;
    first ??= result;
    return result;
  };
}

const fewerInCheckout: typeof check = async (project, options, ports, plugin) => {
  const result = await check(project, options, ports, plugin);
  return isCheckout(project.cwd) ? { ...result, findings: result.findings.slice(1) } : result;
};

describe('check --fix: progress is counted alike on both sides', () => {
  it('[AG-34] a checkout that sees fewer findings does not make an idle batch pass', async () => {
    const { dir, base, requests, outcome } = await drive({
      files: lateFiles(2),
      act: idle,
      hooks: () => ({ check: fewerInCheckout }),
    });
    expect(outcome.lines).toContain(noProgressLine(1));
    expect([requests.length, head(dir), status(dir)]).toStrictEqual([1, base, '']);
  });

  it('[AG-34] a batch that does not lower the live count is rolled back', async () => {
    const hooks = (root: string) => ({ check: staleLiveCheck(root) });
    const { dir, base, requests, outcome } = await drive({ files: FILES, hooks });
    expect(outcome.lines).toContain(noProgressLine(1));
    expect([outcome.exitCode, requests.length, head(dir), status(dir)]).toStrictEqual([
      1,
      1,
      base,
      '',
    ]);
    await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
  });

  it('[AG-34] a rollback that git refuses leaves the batch committed and says so', async () => {
    const { dir, outcome } = await drive({
      files: FILES,
      hooks: (root) => ({ check: staleLiveCheck(root) }),
      ports: atGit('update-ref', passing, failing),
    });
    expect(outcome.lines).toContain(
      failureLine('batch 1 made no progress and is still committed', 'see git log'),
    );
    expect(subjects(dir)).toStrictEqual(['base', SUBJECT]);
    await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
  });
});

describe('check --fix: the dependencies of the checkout', () => {
  const harnessKinds: readonly (readonly [string, (repo: string) => void])[] = [
    ['fixes its batch', () => undefined],
    [
      'also stages everything and commits',
      (repo) => {
        git(repo, 'add', '-A');
        git(repo, 'commit', '-q', '-m', 'harness commit');
      },
    ],
  ];

  for (const [title, after] of harnessKinds) {
    it(`[AG-35] a harness that ${title} leaves node_modules out of the commit`, async () => {
      const linked: boolean[] = [];
      const { dir, requests, outcome } = await drive({
        prepare: async (root) => writeTree(root, { [MARKER]: MARKER_SOURCE }),
        act: async (request) => {
          linked.push(existsSync(join(request.repo, MARKER)));
          await fixBatch(request);
          after(request.repo);
        },
      });
      expect([outcome.exitCode, linked]).toStrictEqual([0, [true]]);
      expect(committedFiles(dir)).toStrictEqual([lateName(1)]);
      expect(lstatSync(join(dir, 'node_modules')).isDirectory()).toBe(true);
      expect(readFileSync(join(dir, MARKER), 'utf8')).toBe(MARKER_SOURCE);
      expectNoCheckout(dir, requests);
    });
  }

  it('[AG-35] a project without node_modules gets none in the checkout', async () => {
    const present: boolean[] = [];
    const { dir, outcome } = await drive({
      act: async (request) => {
        present.push(existsSync(join(request.repo, 'node_modules')));
        await fixBatch(request);
      },
    });
    expect([outcome.exitCode, present, subjects(dir)]).toStrictEqual([
      0,
      [false],
      ['base', SUBJECT],
    ]);
  });
});

const FIXED_TIME = Object.freeze({ nowMs: () => 0 });
const PROGRESS_LINE = 'Preparing worktree (detached HEAD 0000000)';

const refusingWith =
  (stderr: string): Step =>
  async () =>
    await Promise.resolve({ code: 128, stdout: '', stderr });

describe('check --fix: the isolated checkout', () => {
  it('[CO-01] two runs with the same clock time make checkouts in different folders', async () => {
    const ports = (dir: string): Ports => ({ ...atGit('none')(dir), clock: FIXED_TIME });
    const first = await drive({ ports });
    const second = await drive({ ports });
    expect(first.requests[0]?.repo).toBeDefined();
    expect(second.requests[0]?.repo).not.toBe(first.requests[0]?.repo);
  });

  const refusals: readonly (readonly [string, string, string])[] = [
    [
      '[CO-02] a refusal ends with the fatal line that follows the progress line',
      `${PROGRESS_LINE}\nfatal: '/taken' already exists\n`,
      "fatal: '/taken' already exists",
    ],
    [
      '[CO-03][regression] a refusal without a fatal or error line ends with its first line',
      `${PROGRESS_LINE}\nhint: more\n`,
      PROGRESS_LINE,
    ],
    [
      '[CO-04][regression] a silent refusal ends with the exit code of git',
      '',
      'git worktree exited with code 128',
    ],
  ];

  for (const [title, stderr, reason] of refusals) {
    it(title, async () => {
      const ports = atGit('worktree', refusingWith(stderr));
      const { requests, outcome } = await drive({ ports });
      expect(outcome.lines).toContain(
        `check --fix: batch 1 stopped: the isolated checkout could not be made: ${reason}`,
      );
      expect([outcome.exitCode, requests]).toStrictEqual([1, []]);
    });
  }
});
