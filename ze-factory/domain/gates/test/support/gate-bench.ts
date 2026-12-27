import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  DEFAULT_FROZEN_PATHS,
  DEFAULT_PLAN_BASE,
  DEFAULT_PREFLIGHT,
  DEFAULT_GATE_TIMES,
} from '@better-effect/zf-model';
import type { DeniedVariables, ExecError, StateError } from '@better-effect/zf-model';
import type { Exec, ExecOutput, GitPort } from '@better-effect/zf-ports';
import {
  fakeExec,
  fakeGit,
  fakeLog,
  FAKE_SHA,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
} from '@better-effect/zf-testkit';
import type { ExecRule, FakeGit, FakeLog, GitSeed } from '@better-effect/zf-testkit';
import { memoryPassStore } from '../../src/gate-pass-memory.ts';
import type { GatePassStore } from '../../src/gate-pass-memory.ts';
import type { GateName } from '../../src/gate-parse.ts';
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
export const MAIN_SHA = 'a'.repeat(40);
export const RUNNER = 'runner-tree-1';
export const NOW = 1_800_000_000_000;
export const MODULES_FILE = `${WORKTREE}/node_modules/.modules.yaml`;
const ASKED_MARK = '/logs/gate-asked-';
export const MODULES_TEXT = 'layout: default';

export function taskGraphText(
  targets: Readonly<Record<string, string>>,
  dependencies: Readonly<Record<string, readonly string[]>>,
): string {
  const commands = Object.entries(targets).map(([name, command]): [string, unknown] => [
    name,
    { options: { command } },
  ]);
  const edges = Object.entries(dependencies).map(([task, ids]): [string, unknown] => [
    task,
    ids.map((id) => ({ id })),
  ]);
  const names = [
    ...Object.keys(targets).map((name) => `tools:${name}`),
    ...Object.keys(dependencies),
  ];
  const rows = names.map((id): [string, unknown] => [id, { id }]);
  const nodes = { tools: { data: { targets: Object.fromEntries(commands) } } };
  const tasks = { tasks: Object.fromEntries(rows), dependencies: Object.fromEntries(edges) };
  return JSON.stringify({ graph: { nodes }, tasks }, null, 2);
}

export const PLAIN_GRAPH = taskGraphText({ test: 'rstest run' }, { 'tools:test': [] });

export function text(value: string | undefined): () => Op<string | undefined, StateError> {
  return () => async () => Promise.resolve(ok(value));
}

export function rulesOf(patch: readonly ExecRule[] = []): readonly ExecRule[] {
  return [
    ...patch,
    { match: ['pnpm', 'preflight'], output: { stdout: GOOD_PREFLIGHT } },
    { match: ['git', 'rev-list'], output: { stdout: '' } },
    { match: ['pnpm', 'nx', 'run-many', '-t', 'test,e2e'], output: { stdout: PLAIN_GRAPH } },
    { match: ['pnpm', 'nx'] },
    { match: ['node', 'clean-room'], output: { stdout: CLEAN_ROOM } },
    { match: ['node', '--conditions=@better-effect/source'] },
    { match: ['node'] },
  ];
}

export function logKeeping(
  inner: ReturnType<typeof fakeExec>,
  files: Map<string, string>,
): ReturnType<typeof fakeExec> {
  const keeping: Exec = (input) =>
    op<{ errors: ExecError }>('log-keeping-exec')(async (ctx) => {
      const output = await ctx.use(inner(input));
      if (input.logFile === undefined) return output;
      const parts = [output.stdout, output.stderr].filter((part) => part !== '');
      files.set(input.logFile, parts.join('\n'));
      const kept: ExecOutput = { code: output.code, stdout: '', stderr: '' };
      return kept;
    });
  return Object.assign(keeping, { calls: inner.calls });
}

export interface Setup {
  readonly rules?: readonly ExecRule[];
  readonly git?: GitSeed;
  readonly files?: Readonly<Record<string, string>>;
  readonly missing?: readonly string[];
  readonly modules?: string | null;
  readonly input?: Partial<GateInput>;
  readonly env?: Readonly<Record<string, string>>;
  readonly present?: readonly string[];
  readonly absent?: readonly string[];
  readonly runner?: string | undefined;
  readonly tweak?: (git: FakeGit) => GitPort;
  readonly passes?: GatePassStore;
  readonly reuse?: GateDeps['reuse'];
  readonly lanes?: GateDeps['lanes'];
  readonly lintParts?: GateDeps['lintParts'];
  readonly mainSides?: GateDeps['mainSides'];
  readonly trialTree?: GateDeps['trialTree'];
}

export interface Made {
  readonly deps: GateDeps;
  readonly input: GateInput;
  readonly exec: ReturnType<typeof fakeExec>;
  readonly git: FakeGit;
  readonly log: FakeLog;
  readonly passes: GatePassStore;
}

function reuseOf(s: Setup): Pick<GateDeps, 'lanes' | 'lintParts' | 'reuse'> {
  return {
    ...(s.reuse === undefined ? {} : { reuse: s.reuse }),
    ...(s.lanes === undefined ? {} : { lanes: s.lanes }),
    ...(s.lintParts === undefined ? {} : { lintParts: s.lintParts }),
  };
}

function fillFiles(files: Map<string, string>, s: Setup): void {
  const modules = s.modules === undefined ? MODULES_TEXT : s.modules;
  for (const [file, content] of Object.entries({
    [LINT_FILE]: LINT_LOG,
    ...(modules === null ? {} : { [MODULES_FILE]: modules }),
    ...s.files,
  })) {
    if (!(s.missing ?? []).includes(file)) files.set(file, content);
  }
}

export function setup(s: Setup = {}): Made {
  const files = new Map<string, string>();
  const exec = logKeeping(fakeExec(rulesOf(s.rules)), files);
  const git = fakeGit({ commits: 1, remote: { 'origin/main': MAIN_SHA }, ...s.git });
  const log = fakeLog();
  const passes = s.passes ?? memoryPassStore();
  fillFiles(files, s);
  const deps: GateDeps = {
    exec,
    git: s.tweak === undefined ? git : s.tweak(git),
    readText: (file) => text(files.get(file))(),
    exists: (file) => async () =>
      Promise.resolve(
        ok(
          file.includes(ASKED_MARK)
            ? files.has(file)
            : (s.present ?? []).includes(file) ||
                (file.startsWith(`${SAMPLE_MAIN_CLONE}/`) && !(s.absent ?? []).includes(file)),
        ),
      ),
    clearLog: (file) => async () => {
      files.set(file, '');
      return Promise.resolve(ok(undefined));
    },
    env: { PATH: '/bin', GH_TOKEN: 'secret', GITHUB_TOKEN: 'secret2', ...s.env },
    denied: DENIED,
    passes,
    runner: s.runner,
    ...reuseOf(s),
    now: () => NOW,
    log,
    ...(s.mainSides === undefined ? {} : { mainSides: s.mainSides }),
    ...(s.trialTree === undefined ? {} : { trialTree: s.trialTree }),
    remoteWaitsMs: [0, 0, 0],
    times: () => DEFAULT_GATE_TIMES,
  };
  const input: GateInput = {
    state: 'green',
    slot: 'mbp-worker-1',
    issue: 3570,
    frozenSha: undefined,
    branch: undefined,
    runID: 'run-1',
    worktree: WORKTREE,
    mainClone: SAMPLE_MAIN_CLONE,
    runDir: SAMPLE_RUN_DIR,
    round: 1,
    expectedRedFailures: false,
    repository: SAMPLE_REPOSITORY,
    pull: undefined,
    commands: {
      redScope: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
      cleanRoom: ['node', 'clean-room', '{mainClone}'],
      cacheFolder: '.nx/cache',
      preflight: DEFAULT_PREFLIGHT,
      planBase: DEFAULT_PLAN_BASE,
      frozenPaths: DEFAULT_FROZEN_PATHS,
    },
    token: () => async () => Promise.resolve(ok('tok')),
    stopped: () => false,
    ...s.input,
  };
  return { deps, input, exec, git, log, passes };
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

export async function storedGatesOf(made: Pick<Made, 'passes'>): Promise<GateName[]> {
  const read = await run(made.passes.read());
  return read.kind === 'ok' ? read.value.map((pass) => pass.gate) : [];
}

export const REMOTE_SHA = 'c'.repeat(40);

export function movedBy(
  ahead: number,
  branch = 'issue-3570',
): { readonly remote: Record<string, string>; readonly ranges: Record<string, number> } {
  return {
    remote: { [branch]: REMOTE_SHA, [`origin/${branch}`]: REMOTE_SHA },
    ranges: { [`${SAMPLE_MAIN_CLONE} ${FAKE_SHA}..origin/${branch}`]: ahead },
  };
}

export function whyOf(result: GateResult): string {
  return result.kind === 'follow-up' ? result.findings.map((found) => found.what).join('; ') : '';
}

export function logsOf(result: GateResult): readonly string[] {
  return result.kind === 'follow-up' ? result.findings.flatMap((found) => found.logs) : [];
}
