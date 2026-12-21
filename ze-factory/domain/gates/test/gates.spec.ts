import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, DeniedVariables } from '@better-effect/zf-model';
import { TrackerError } from '@better-effect/zf-model';
import { runGates, sessionPushCheck } from '../src/gates.ts';
import type { GateDeps, GateInput, GateResult } from '../src/gates.ts';
import {
  fakeExec,
  FAKE_SHA,
  fakeGit,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
} from '@better-effect/zf-testkit';
import type { ExecRule, GitSeed } from '@better-effect/zf-testkit';

const DENIED: DeniedVariables = Object.freeze({
  names: Object.freeze([
    'CLAUDECODE',
    'CLAUDE_CODE_MESSAGING_SOCKET',
    'CLAUDE_CODE_MESSAGING_TOKEN',
  ]),
  prefixes: Object.freeze(['CLAUDE_CODE_']),
});
const WORKTREE = '/work/wt';
const GOOD_PREFLIGHT = [
  'build-lint  1.0s  ok',
  'affected  2.0s  ok',
  'repository  3.0s  ok',
  'no-stubs  4.0s  ok',
].join('\n');
const LINT_LOG = 'changed-lint: scanned 3 files, 0 findings';
const LINT_FILE = `${WORKTREE}/.nx/preflight-logs/repository.log`;
const CLEAN_ROOM = 'clean-room: 0 shared lines';

function text(value: string | undefined): () => Op<string | undefined, StateError> {
  return () => async () => Promise.resolve(ok(value));
}

function rulesOf(patch: readonly ExecRule[] = []): readonly ExecRule[] {
  return [
    ...patch,
    { match: ['pnpm', 'preflight'], output: { stdout: GOOD_PREFLIGHT } },
    { match: ['git', 'rev-list'], output: { stdout: '' } },
    { match: ['pnpm', 'nx'] },
    { match: ['node', 'clean-room'], output: { stdout: CLEAN_ROOM } },
    { match: ['node', '--conditions=@better-effect/source'] },
    { match: ['node'] },
  ];
}

interface Setup {
  readonly rules?: readonly ExecRule[];
  readonly git?: GitSeed;
  readonly files?: Readonly<Record<string, string>>;
  readonly input?: Partial<GateInput>;
  readonly env?: Readonly<Record<string, string>>;
  readonly present?: readonly string[];
}

function setup(s: Setup = {}) {
  const exec = fakeExec(rulesOf(s.rules));
  const git = fakeGit({ commits: 1, ...s.git });
  const files: Readonly<Record<string, string>> = { [LINT_FILE]: LINT_LOG, ...s.files };
  const deps: GateDeps = {
    exec,
    git,
    readText: (file) => text(files[file])(),
    exists: (file) => async () => Promise.resolve(ok((s.present ?? []).includes(file))),
    env: { PATH: '/bin', GH_TOKEN: 'secret', GITHUB_TOKEN: 'secret2', ...s.env },
    denied: DENIED,
  };
  const input: GateInput = {
    state: 'green',
    issue: 3570,
    worktree: WORKTREE,
    mainClone: SAMPLE_MAIN_CLONE,
    runDir: SAMPLE_RUN_DIR,
    round: 1,
    expectedRedFailures: false,
    repository: SAMPLE_REPOSITORY,
    pull: undefined,
    commands: {
      redScope: ['node', 'red-scope.ts'],
      cleanRoom: ['node', 'clean-room', '{mainClone}'],
      cacheFolder: '.nx/cache',
    },
    token: () => async () => Promise.resolve(ok('tok')),
    stopped: () => false,
    ...s.input,
  };
  return { deps, input, exec, git };
}

async function gate(s: Setup = {}): Promise<{ result: GateResult; s: ReturnType<typeof setup> }> {
  const made = setup(s);
  const outcome = await run(runGates(made.deps, made.input));
  const result: GateResult =
    outcome.kind === 'ok' ? outcome.value : { kind: 'failed', cause: `runGates ${outcome.kind}` };
  return { result, s: made };
}

describe('gates: unit tests generated from this BDD description: Given a worktree on an issue branch When the gates run Then each gate gives its result', () => {
  it('[GAT-01] passes with the head sha when every green gate is clean', async () => {
    const { result, s } = await gate();
    expect(result).toStrictEqual({ kind: 'pass', head: FAKE_SHA });
    expect(s.exec.calls.map((call) => call.command)).toContain('pnpm');
  });

  it('[GAT-01C] the clean-room command leaves out a scan folder that the worktree does not hold and keeps one that it holds (valid)', async () => {
    const { result, s } = await gate({
      present: [`${WORKTREE}/tools`],
      input: {
        commands: {
          redScope: ['node', 'red-scope.ts'],
          cleanRoom: ['node', 'clean-room', '{mainClone}', '{present}tools', '{present}ze-factory'],
          cacheFolder: '.nx/cache',
        },
      },
    });
    expect(result).toStrictEqual({ kind: 'pass', head: FAKE_SHA });
    expect(s.exec.calls.map((call) => call.args)).toContainEqual([
      'clean-room',
      SAMPLE_MAIN_CLONE,
      'tools',
    ]);
  });

  it('[GAT-01B] the group lines are read from the log file when the exec keeps the output only there (exceptional)', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: '' } }],
      files: { [`${SAMPLE_RUN_DIR}/logs/gate-1-preflight.log`]: GOOD_PREFLIGHT },
    });
    expect(result).toStrictEqual({ kind: 'pass', head: FAKE_SHA });
  });

  it('[GAT-02] returns a follow-up for clean-tree when files are uncommitted', async () => {
    const { result } = await gate({ git: { status: ['M a.ts', '?? b.ts'] } });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'clean-tree' });
  });

  it('[GAT-03] returns nothing-to-push when there are no commits and no remote branch', async () => {
    const { result } = await gate({ git: { commits: 0 } });
    expect(result).toStrictEqual({ kind: 'nothing-to-push' });
  });

  it('[GAT-04] goes on when the branch has no new commits but the remote head differs', async () => {
    const { result } = await gate({
      git: { commits: 0, remote: { 'issue-3570': 'c'.repeat(40) } },
    });
    expect(result.kind).toBe('pass');
  });

  it('[GAT-05] fails with foreign-commits when other people pushed to the branch', async () => {
    const { result } = await gate({
      git: { remote: { 'issue-3570': 'c'.repeat(40) } },
      rules: [{ match: ['git', 'rev-list'], output: { stdout: 'deadbeef\n' } }],
    });
    expect(result).toMatchObject({ kind: 'failed' });
    expect(result.kind === 'failed' ? result.cause : '').toContain('foreign-commits');
  });

  it('[GAT-06] aborts the merge and asks for a merge when the remote moved and conflicts', async () => {
    const { result, s } = await gate({
      git: { remote: { 'issue-3570': 'c'.repeat(40) }, merge: 'conflict' },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'remote-moved' });
    expect(s.git.calls.map((call) => call.method)).toContain('abortMerge');
  });

  it('[GAT-07] merges the remote and goes on when the merge is clean', async () => {
    const { result, s } = await gate({ git: { remote: { 'issue-3570': 'c'.repeat(40) } } });
    expect(result.kind).toBe('pass');
    expect(s.git.calls.map((call) => call.method)).toContain('merge');
  });

  it('[GAT-08] returns a follow-up with the group log file when a preflight group fails', async () => {
    const stdout = [
      'build-lint  1.0s  ok',
      'affected  2.0s  FAIL',
      'repository  3.0s  ok',
      'no-stubs  4.0s  ok',
      '--- affected (.nx/preflight-logs/affected.log) ---',
      'boom',
    ].join('\n');
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(result.kind === 'follow-up' ? result.logs : []).toContain(
      '.nx/preflight-logs/affected.log',
    );
  });

  it('[GAT-09] fails with gate-output when preflight prints no group line', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: 'nothing useful' } }],
    });
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-output');
  });

  it('[GAT-10] counts a timed-out group as passed when its specs pass alone', async () => {
    const stdout = [
      'build-lint  1.0s  FAIL',
      'affected  2.0s  ok',
      'repository  3.0s  ok',
      'no-stubs  4.0s  ok',
      '--- build-lint (.nx/preflight-logs/build-lint.log) ---',
      'Worker did not start within 30s test/slow.spec.ts',
    ].join('\n');
    const { result, s } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(result.kind).toBe('pass');
    expect(s.exec.calls.some((call) => call.args.includes('test/slow.spec.ts'))).toBe(true);
  });

  it('[GAT-11] keeps the failure when the timed-out spec fails again', async () => {
    const stdout = [
      'build-lint  1.0s  FAIL',
      'affected  2.0s  ok',
      'repository  3.0s  ok',
      'no-stubs  4.0s  ok',
      '--- build-lint (.nx/preflight-logs/build-lint.log) ---',
      'ETIMEDOUT test/slow.spec.ts',
    ].join('\n');
    const { result } = await gate({
      rules: [
        {
          match: ['node', '/work/effect/node_modules/@rstest/core/bin/rstest.js'],
          output: { code: 1 },
        },
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-12] accepts a failing affected group in a red run that expects red failures', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result } = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(result.kind).toBe('pass');
  });

  it('[GAT-12b] m5: a failing affected group in a spec that the RED commits changed is accepted', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result } = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      files: {
        [`${WORKTREE}/.nx/preflight-logs/affected.log`]:
          'FAIL packages/x/test/x.spec.ts > [X-01] fails on the stub',
      },
      git: { diff: 'packages/x/test/x.spec.ts\npackages/x/src/x.ts\n' },
    });
    expect(result.kind).toBe('pass');
  });

  it('[GAT-12c] m5: a failing affected group in a spec that no RED commit changed is a follow-up that names the spec', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result } = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      files: {
        [`${WORKTREE}/.nx/preflight-logs/affected.log`]:
          'FAIL packages/old/test/old.spec.ts > [OLD-01] was green\nFAIL packages/x/test/x.spec.ts > [X-01]',
      },
      git: { diff: 'packages/x/test/x.spec.ts\n' },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(result.kind === 'follow-up' ? result.why : '').toContain(
      'packages/old/test/old.spec.ts',
    );
    expect(result.kind === 'follow-up' ? result.why : '').not.toContain(
      'packages/x/test/x.spec.ts',
    );
  });

  it('[GAT-12e] a failing spec that the log names relative to its project matches the changed file by its full path and not by a longer name (exceptional)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const own = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      files: { [`${WORKTREE}/.nx/preflight-logs/affected.log`]: 'FAIL test/x.spec.ts > [X-01]' },
      git: { diff: 'packages/x/test/x.spec.ts\n' },
    });
    expect(own.result.kind).toBe('pass');
    const other = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      files: { [`${WORKTREE}/.nx/preflight-logs/affected.log`]: 'FAIL st/x.spec.ts > [X-01]' },
      git: { diff: 'packages/x/test/x.spec.ts\n' },
    });
    expect(other.result.kind).toBe('follow-up');
  });

  it('[GAT-12d] m5: a failing spec with an empty diff of the RED commits is unverified and refused', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result } = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      files: { [`${WORKTREE}/.nx/preflight-logs/affected.log`]: 'FAIL a/b.spec.ts' },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-13] rejects a failing affected group in a red run that did not expect it', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result } = await gate({
      input: { state: 'red' },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-14] returns a follow-up when the changed-lint log is missing', async () => {
    const { result } = await gate({ files: { [LINT_FILE]: '' } });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-14B] the repository log holds no changed-lint count because nx hid the output of a passed task: the runner runs changed-lint itself, and 0 findings pass (valid)', async () => {
    const { result, s } = await gate({
      files: { [LINT_FILE]: 'NX   Successfully ran targets' },
      rules: [
        {
          match: ['pnpm', 'nx', 'run', 'tools:changed-lint', '--output-style=static'],
          output: { stdout: 'changed-lint: 1 files, 0 findings' },
        },
      ],
    });
    expect(result.kind).not.toBe('follow-up');
    expect(
      s.exec.calls
        .filter((call) => call.args.includes('tools:changed-lint'))
        .map((call) => call.args),
    ).toStrictEqual([['nx', 'run', 'tools:changed-lint', '--output-style=static']]);
  });

  it('[GAT-14E] a diff with no file to lint passes: changed-lint prints "0 files", in the repository log or in the runner own run (valid)', async () => {
    const logged = await gate({ files: { [LINT_FILE]: 'changed-lint: 0 files' } });
    expect(logged.result).toStrictEqual({ kind: 'pass', head: FAKE_SHA });
    const own = await gate({
      files: { [LINT_FILE]: '' },
      rules: [
        {
          match: ['pnpm', 'nx', 'run', 'tools:changed-lint', '--output-style=static'],
          output: { stdout: '> nx run tools:changed-lint\nchanged-lint: 0 files\n NX   ok' },
        },
      ],
    });
    expect(own.result).toStrictEqual({ kind: 'pass', head: FAKE_SHA });
  });

  it('[GAT-14F] "0 files" beside a count of findings does not hide the findings, and "10 files" alone is no count (invalid)', async () => {
    const mixed = await gate({
      files: { [LINT_FILE]: 'changed-lint: 0 files\nchanged-lint: 2 files, 1 findings' },
    });
    expect(mixed.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    const other = await gate({
      files: { [LINT_FILE]: 'changed-lint: 10 files' },
      rules: [
        {
          match: ['pnpm', 'nx', 'run', 'tools:changed-lint', '--output-style=static'],
          output: { stdout: 'changed-lint: 10 files' },
        },
      ],
    });
    expect(other.result).toMatchObject({
      kind: 'follow-up',
      gate: 'preflight',
      why: 'changed-lint did not report 0 findings',
    });
  });

  it('[GAT-14C] the runner own changed-lint run reports findings or exits with an error: a follow-up names changed-lint (invalid, exceptional)', async () => {
    const found = await gate({
      files: { [LINT_FILE]: '' },
      rules: [
        {
          match: ['pnpm', 'nx', 'run', 'tools:changed-lint', '--output-style=static'],
          output: { stdout: 'changed-lint: 1 files, 2 findings', code: 1 },
        },
      ],
    });
    expect(found.result).toMatchObject({
      kind: 'follow-up',
      gate: 'preflight',
      why: 'changed-lint did not report 0 findings',
    });
    const broken = await gate({
      files: { [LINT_FILE]: '' },
      rules: [
        {
          match: ['pnpm', 'nx', 'run', 'tools:changed-lint', '--output-style=static'],
          output: { stdout: 'changed-lint: 1 files, 0 findings', code: 1 },
        },
      ],
    });
    expect(broken.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-14D] the runner own changed-lint run reports findings: the follow-up attaches the log of that run after the preflight log, so the worker sees the findings (invalid)', async () => {
    const { result } = await gate({
      files: { [LINT_FILE]: '' },
      rules: [
        {
          match: ['pnpm', 'nx', 'run', 'tools:changed-lint', '--output-style=static'],
          output: { stdout: 'changed-lint: 1 files, 2 findings', code: 1 },
        },
      ],
    });
    expect(result.kind === 'follow-up' ? result.logs : []).toStrictEqual([
      `${SAMPLE_RUN_DIR}/logs/gate-1-preflight.log`,
      `${SAMPLE_RUN_DIR}/logs/gate-1-changed-lint.log`,
    ]);
  });

  it('[GAT-15] returns a follow-up when changed-lint reports findings', async () => {
    const { result } = await gate({
      files: { [LINT_FILE]: 'changed-lint: scanned 3 files, 2 findings' },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-16] returns a follow-up when the clean room does not print 0 shared lines', async () => {
    const { result } = await gate({
      rules: [{ match: ['node', 'clean-room'], output: { stdout: 'clean-room: 12 shared lines' } }],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
  });

  it('[GAT-17] returns a follow-up when the clean room was skipped', async () => {
    const { result } = await gate({
      rules: [
        {
          match: ['node', 'clean-room'],
          output: { stdout: `${CLEAN_ROOM}\nclean-room check skipped` },
        },
      ],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
  });

  it('[GAT-18] runs the red scope with the head, the token and the condition flag', async () => {
    const { result, s } = await gate({
      input: {
        state: 'red',
        pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
      },
    });
    expect(result.kind).toBe('pass');
    const call = s.exec.calls.find((entry) => entry.args.includes('red-scope.ts'));
    expect(call?.args[0]).toBe('--conditions=@better-effect/source');
    expect(call?.args.at(-1)).toBe(FAKE_SHA);
    expect(call?.cwd).toBe(SAMPLE_MAIN_CLONE);
    expect(call?.env).toMatchObject({
      GITHUB_TOKEN: 'tok',
      GITHUB_REPOSITORY: SAMPLE_REPOSITORY,
      GITHUB_HEAD_REF: 'issue-3570',
      PR_BODY: 'Closes #3570',
    });
  });

  it('[GAT-19] fails with gate-token when the token cannot be read', async () => {
    const { result } = await gate({
      input: {
        state: 'red',
        pull: { number: 7, branch: 'issue-3570', body: '' },
        token: () => async () =>
          Promise.resolve(
            err(
              new TrackerError({
                message: 'no token',
                class: 'outage',
                status: undefined,
                write: false,
              }),
            ),
          ),
      },
    });
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-token');
  });

  it('[GAT-20] returns a follow-up when the red scope list was not read', async () => {
    const { result } = await gate({
      input: { state: 'red' },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: { stdout: 'the approved red-files list was not read' },
        },
      ],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-scope' });
  });

  it('[GAT-20A] the first RED push has no PR: the red scope gets the token, the repository, the issue branch and a body that links the issue (valid)', async () => {
    const { result, s } = await gate({ input: { state: 'red', pull: undefined } });
    expect(result).toStrictEqual({ kind: 'pass', head: FAKE_SHA });
    const call = s.exec.calls.find((entry) => entry.args.includes('red-scope.ts'));
    expect(call?.cwd).toBe(SAMPLE_MAIN_CLONE);
    expect(call?.env).toMatchObject({
      GITHUB_TOKEN: 'tok',
      GITHUB_REPOSITORY: SAMPLE_REPOSITORY,
      GITHUB_HEAD_REF: 'issue-3570',
      PR_BODY: 'Closes #3570',
    });
  });

  it('[GAT-20B] the first RED push with a file outside the approved list fails with the red scope log (invalid)', async () => {
    const { result } = await gate({
      input: { state: 'red', pull: undefined },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: {
            code: 1,
            stdout:
              'RED commits up to abcdef1 touch files outside the RED scope:\ntools/config/x.json',
          },
        },
      ],
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'red-scope',
      why: 'the red scope check failed',
      logs: [`${SAMPLE_RUN_DIR}/logs/gate-1-red-scope.log`],
    });
  });

  it('[GAT-20C] the first RED push fails with gate-token when the token cannot be read, with no PR to blame (exceptional)', async () => {
    const { result, s } = await gate({
      input: {
        state: 'red',
        pull: undefined,
        token: () => async () =>
          Promise.resolve(
            err(
              new TrackerError({
                message: 'no token',
                class: 'outage',
                status: undefined,
                write: false,
              }),
            ),
          ),
      },
    });
    expect(result).toStrictEqual({ kind: 'failed', cause: 'gate-token: no token' });
    expect(s.exec.calls.some((entry) => entry.args.includes('red-scope.ts'))).toBe(false);
  });

  it('[GAT-20D] the follow-up names the reason that the red scope check printed for the unread plan (exceptional)', async () => {
    const reason = 'GitHub answered 502 for the comments of #3570';
    const { result } = await gate({
      input: { state: 'red', pull: undefined },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: {
            code: 1,
            stdout: `RED scope (DL-423): the approved red-files list was not read: ${reason}\nmore`,
          },
        },
      ],
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'red-scope',
      why: `the approved red-files list was not read: ${reason}`,
      logs: [`${SAMPLE_RUN_DIR}/logs/gate-1-red-scope.log`],
    });
  });

  it('[GAT-21] keeps the secrets out of the gate environment and pins the Nx cache', async () => {
    const { s } = await gate();
    const call = s.exec.calls.find((entry) => entry.command === 'pnpm');
    expect(call?.env).toMatchObject({
      PATH: '/bin',
      NX_DAEMON: 'false',
      NX_CACHE_DIRECTORY: `${SAMPLE_MAIN_CLONE}/.nx/cache`,
    });
    expect(call?.env?.['GH_TOKEN']).toBeUndefined();
    expect(call?.env?.['GITHUB_TOKEN']).toBeUndefined();
  });

  it('[GAT-21b] every gate runs without the Nx root, the messaging variables and any gh login, and cannot push', async () => {
    const { s } = await gate({
      env: {
        NX_WORKSPACE_ROOT_PATH: '/main',
        CLAUDECODE: '1',
        CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/s',
        CLAUDE_CODE_MESSAGING_TOKEN: 'tok',
        CLAUDE_CONFIG_DIR: '/cfg',
      },
    });
    expect(s.exec.calls.length).toBeGreaterThan(0);
    for (const call of s.exec.calls) {
      expect(call.env?.['NX_WORKSPACE_ROOT_PATH']).toBeUndefined();
      expect(call.env?.['CLAUDECODE']).toBeUndefined();
      expect(call.env?.['CLAUDE_CODE_MESSAGING_SOCKET']).toBeUndefined();
      expect(call.env?.['CLAUDE_CODE_MESSAGING_TOKEN']).toBeUndefined();
      expect(call.env?.['GH_TOKEN']).toBeUndefined();
      expect(call.env).toMatchObject({
        CLAUDE_CONFIG_DIR: '/cfg',
        GH_CONFIG_DIR: `${SAMPLE_MAIN_CLONE}/.nx/cache/gh-empty`,
        GIT_CONFIG_VALUE_0: 'no-push://agent-director',
      });
    }
  });

  it('[GAT-21c] the red scope is the only gate that gets the token, and it runs from the main clone', async () => {
    const { s } = await gate({
      input: { state: 'red', pull: { number: 7, branch: 'issue-3570', body: '' } },
    });
    const withToken = s.exec.calls.filter((call) => call.env?.['GITHUB_TOKEN'] !== undefined);
    expect(withToken.map((call) => call.cwd)).toStrictEqual([SAMPLE_MAIN_CLONE]);
    const others = s.exec.calls.filter((call) => call.env?.['GITHUB_TOKEN'] === undefined);
    expect(others.every((call) => call.cwd === WORKTREE)).toBe(true);
  });

  it('[GAT-22] turns a command that cannot start into a follow-up instead of a defect', async () => {
    const { result } = await gate({
      rules: [{ match: ['node', 'clean-room'], error: 'not-installed' }],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
  });

  it('[GAT-23] fails with stopped-by-a-person when the stop flag is set', async () => {
    const { result } = await gate({ input: { stopped: () => true } });
    expect(result).toStrictEqual({ kind: 'failed', cause: 'stopped-by-a-person' });
  });

  it('[GAT-24] fails when git cannot read the status', async () => {
    const made = setup();
    made.git.failNext('status', 'fatal');
    const outcome = await run(runGates(made.deps, made.input));
    expect(outcome).toMatchObject({ kind: 'ok', value: { kind: 'failed' } });
  });

  it('[GAT-25] writes each gate log under the run folder logs directory', async () => {
    const { s } = await gate({ input: { round: 2 } });
    const logs = s.exec.calls.flatMap((call) => (call.logFile === undefined ? [] : [call.logFile]));
    expect(logs).toContain(`${SAMPLE_RUN_DIR}/logs/gate-2-preflight.log`);
  });
});

describe('sessionPushCheck: unit tests generated from this BDD description: Given a branch and the run commits When the push is checked Then the pushed sha is returned or nothing', () => {
  const input = {
    issue: 3570,
    worktree: WORKTREE,
    baseSha: 'b'.repeat(40),
    directorHead: FAKE_SHA,
  };

  it('[GAT-26] returns the remote head when it is a run commit', async () => {
    const git = fakeGit({ remote: { 'issue-3570': 'c'.repeat(40) }, own: ['c'.repeat(40)] });
    expect(await run(sessionPushCheck(git, input))).toStrictEqual({
      kind: 'ok',
      value: 'c'.repeat(40),
    });
  });

  it('[GAT-27] returns nothing when there is no remote branch', async () => {
    const git = fakeGit({ own: ['c'.repeat(40)] });
    expect(await run(sessionPushCheck(git, input))).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[GAT-28] returns nothing when git fails', async () => {
    const git = fakeGit({ remote: { 'issue-3570': 'c'.repeat(40) } });
    git.failNext('ownCommits', 'fatal');
    expect(await run(sessionPushCheck(git, input))).toStrictEqual({ kind: 'ok', value: undefined });
  });
});
