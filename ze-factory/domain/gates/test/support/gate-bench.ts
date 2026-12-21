import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { DeniedVariables } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import {
  fakeExec,
  fakeGit,
  fakeLog,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
} from '@better-effect/zf-testkit';
import type { ExecRule, FakeGit, FakeLog, GitSeed } from '@better-effect/zf-testkit';
import { gatePassStore } from '../../src/gate-pass-store.ts';
import type { GatePassStore, PassFiles } from '../../src/gate-pass-store.ts';
import { runGates } from '../../src/gates.ts';
import type { GateDeps, GateInput, GateResult } from '../../src/gates.ts';

export const DENIED: DeniedVariables = Object.freeze({
  names: Object.freeze([
    'CLAUDECODE',
    'CLAUDE_CODE_MESSAGING_SOCKET',
    'CLAUDE_CODE_MESSAGING_TOKEN',
  ]),
  prefixes: Object.freeze(['CLAUDE_CODE_']),
});
export const WORKTREE = '/work/wt';
export const GOOD_PREFLIGHT = [
  'build-lint  1.0s  ok',
  'affected  2.0s  ok',
  'repository  3.0s  ok',
  'no-stubs  4.0s  ok',
].join('\n');
export const LINT_LOG = 'changed-lint: scanned 3 files, 0 findings';
export const LINT_FILE = `${WORKTREE}/.nx/preflight-logs/repository.log`;
export const CLEAN_ROOM = 'clean-room: 0 shared lines';
export const LINT_ARGS = ['nx', 'run', 'tools:changed-lint', '--output-style=static'];
export const MAIN_SHA = 'a'.repeat(40);
export const PASS_FILE = '/home/octo/gate-passes.json';
export const RUNNER = 'runner-tree-1';
export const NOW = 1_800_000_000_000;

export function text(value: string | undefined): () => Op<string | undefined, StateError> {
  return () => async () => Promise.resolve(ok(value));
}

export function rulesOf(patch: readonly ExecRule[] = []): readonly ExecRule[] {
  return [
    ...patch,
    { match: ['pnpm', 'preflight'], output: { stdout: GOOD_PREFLIGHT } },
    { match: ['git', 'rev-list'], output: { stdout: '' } },
    { match: ['pnpm', 'nx', 'run', 'tools:changed-lint'], output: { stdout: LINT_LOG } },
    { match: ['pnpm', 'nx'] },
    { match: ['node', 'clean-room'], output: { stdout: CLEAN_ROOM } },
    { match: ['node', '--conditions=@better-effect/source'] },
    { match: ['node'] },
  ];
}

export interface PassDisk {
  readonly files: Map<string, string>;
  readonly writes: string[];
  readonly renames: [string, string][];
  readonly port: PassFiles;
  broken: { read: boolean; write: boolean; rename: boolean };
}

function failure(what: string): StateError {
  return new StateError({ message: `fake ${what} failed`, file: PASS_FILE, problems: [what] });
}

export function passDisk(initial: Readonly<Record<string, string>> = {}): PassDisk {
  const files = new Map<string, string>(Object.entries(initial));
  const writes: string[] = [];
  const renames: [string, string][] = [];
  const broken = { read: false, write: false, rename: false };
  const disk: PassDisk = {
    files,
    writes,
    renames,
    broken,
    port: {
      readText: (file) => async () =>
        Promise.resolve(broken.read ? err(failure('read')) : ok(files.get(file))),
      writeText: (file, body) => async () => {
        if (broken.write) return Promise.resolve(err(failure('write')));
        writes.push(file);
        files.set(file, body);
        return Promise.resolve(ok(undefined));
      },
      remove: (file) => async () => {
        files.delete(file);
        return Promise.resolve(ok(undefined));
      },
      rename: (from, to) => async () => {
        if (broken.rename) return Promise.resolve(err(failure('rename')));
        renames.push([from, to]);
        const body = files.get(from);
        files.delete(from);
        if (body !== undefined) files.set(to, body);
        return Promise.resolve(ok(undefined));
      },
    },
  };
  return disk;
}

export interface Setup {
  readonly rules?: readonly ExecRule[];
  readonly git?: GitSeed;
  readonly files?: Readonly<Record<string, string>>;
  readonly input?: Partial<GateInput>;
  readonly env?: Readonly<Record<string, string>>;
  readonly present?: readonly string[];
  readonly runner?: string | undefined;
  readonly disk?: PassDisk;
  readonly tweak?: (git: FakeGit) => GitPort;
  readonly passes?: GatePassStore;
}

export interface Made {
  readonly deps: GateDeps;
  readonly input: GateInput;
  readonly exec: ReturnType<typeof fakeExec>;
  readonly git: FakeGit;
  readonly log: FakeLog;
  readonly disk: PassDisk;
}

export function setup(s: Setup = {}): Made {
  const exec = fakeExec(rulesOf(s.rules));
  const git = fakeGit({ commits: 1, remote: { 'origin/main': MAIN_SHA }, ...s.git });
  const log = fakeLog();
  const disk = s.disk ?? passDisk();
  const files: Readonly<Record<string, string>> = { [LINT_FILE]: LINT_LOG, ...s.files };
  const deps: GateDeps = {
    exec,
    git: s.tweak === undefined ? git : s.tweak(git),
    readText: (file) => text(files[file])(),
    exists: (file) => async () => Promise.resolve(ok((s.present ?? []).includes(file))),
    env: { PATH: '/bin', GH_TOKEN: 'secret', GITHUB_TOKEN: 'secret2', ...s.env },
    denied: DENIED,
    passes: s.passes ?? gatePassStore(disk.port, PASS_FILE),
    runner: s.runner,
    now: () => NOW,
    log,
  };
  const input: GateInput = {
    state: 'green',
    slot: 'mbp-worker-1',
    issue: 3570,
    runID: 'run-1',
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
  return { deps, input, exec, git, log, disk };
}

export async function gate(s: Setup = {}): Promise<{ result: GateResult; s: Made }> {
  const made = setup(s);
  const outcome = await run(runGates(made.deps, made.input));
  const result: GateResult =
    outcome.kind === 'ok' ? outcome.value : { kind: 'failed', cause: `runGates ${outcome.kind}` };
  return { result, s: made };
}

export async function again(made: Made): Promise<GateResult> {
  const outcome = await run(runGates(made.deps, made.input));
  return outcome.kind === 'ok'
    ? outcome.value
    : { kind: 'failed', cause: `runGates ${outcome.kind}` };
}

export function gateNamesOf(made: Made): string[] {
  return made.exec.calls.flatMap((call) => {
    const name = /gate-\d+-(.+)\.log$/u.exec(call.logFile ?? '')?.[1];
    return name === undefined ? [] : [name];
  });
}
