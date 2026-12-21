import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';

import {
  CHANGED_LINT_COMMAND,
  changedLintCounted,
  GATE_LIMIT_MS,
  sameSpec,
  PREFLIGHT_LOG_DIR,
  RED_SCOPE_UNREAD,
  changedLintPassed,
  cleanRoomPassed,
  failedSpecs,
  sessionPushed,
  gateEnv,
  gatesOf,
  groupLogFileOf,
  groupLogOf,
  parsePreflight,
  preflightVerdict,
  timedOutSpecs,
} from './gate-parse.ts';
import type { GateName, GroupLine } from './gate-parse.ts';
import type { StateError, TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { DeniedVariables } from '@better-effect/zf-model/internal/guarded-env.ts';
import type { Command, Environment } from '@better-effect/zf-model/internal/model.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type { GitPort } from '@better-effect/zf-ports/internal/git.ts';

export interface GateCommands {
  readonly redScope: Command;
  readonly cleanRoom: Command;
  readonly cacheFolder: string;
}
export interface GateDeps {
  readonly exec: Exec;
  readonly git: GitPort;
  readonly readText: (file: string) => Op<string | undefined, StateError>;
  readonly env: Environment;
  readonly denied: DeniedVariables;
}
export interface GateInput {
  readonly state: 'red' | 'green';
  readonly issue: number;
  readonly worktree: string;
  readonly mainClone: string;
  readonly runDir: string;
  readonly round: number;
  readonly expectedRedFailures: boolean;
  readonly repository: string;
  readonly pull:
    | { readonly number: number; readonly branch: string; readonly body: string }
    | undefined;
  readonly commands: GateCommands;
  readonly token: () => Op<string, TrackerError>;
  readonly stopped: () => boolean;
}
export type GateResult =
  | { readonly kind: 'pass'; readonly head: string }
  | { readonly kind: 'nothing-to-push' }
  | {
      readonly kind: 'follow-up';
      readonly gate: GateName;
      readonly why: string;
      readonly logs: readonly string[];
    }
  | { readonly kind: 'failed'; readonly cause: string };
type Step = Exclude<GateResult, { readonly kind: 'pass' }> | { readonly kind: 'ok' };
interface Gate {
  readonly d: GateDeps;
  readonly i: GateInput;
  readonly env: Environment;
}
interface Ran {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly log: string;
}

function logOf(g: Gate, name: string): string {
  return path.join(g.i.runDir, 'logs', `gate-${String(g.i.round)}-${name}.log`);
}

function followUp(gate: GateName, why: string, logs: readonly string[] = []): Step {
  return { kind: 'follow-up', gate, why, logs };
}

function failed(cause: string): Step {
  return { kind: 'failed', cause };
}

function runOf(
  g: Gate,
  name: string,
  command: Command,
  extra: Environment = {},
  cwd: string = g.i.worktree,
): Op<Ran> {
  return op('gate-command')(async (ctx) => {
    const [program = '', ...args] = command;
    const log = logOf(g, name);
    const result = await ctx.use(
      attempt(
        g.d.exec({
          command: program,
          args,
          cwd,
          env: { ...g.env, ...extra },
          timeout: GATE_LIMIT_MS,
          logFile: log,
        }),
      ),
    );
    if (result.kind !== 'ok') return { code: -1, stdout: '', stderr: result.error.message, log };
    const read = await ctx.use(attempt(g.d.readText(log)));
    const stdout =
      read.kind === 'ok' && read.value !== undefined ? read.value : result.value.stdout;
    return { ...result.value, stdout, log };
  });
}

function cleanTree(g: Gate): Op<Step> {
  return op('gate-clean-tree')(async (ctx) => {
    const status = await ctx.use(attempt(g.d.git.status(g.i.worktree)));
    if (status.kind === 'failed') return failed(`git status: ${status.error.message}`);
    return status.value.length === 0
      ? { kind: 'ok' }
      : followUp('clean-tree', `uncommitted files: ${status.value.join(', ')}`);
  });
}

function hasCommits(g: Gate): Op<Step> {
  return op('gate-has-commits')(async (ctx) => {
    const { git } = g.d;
    const count = await ctx.use(attempt(git.countCommits(g.i.worktree, 'origin/main..HEAD')));
    const remote = await ctx.use(attempt(git.remoteHead(`issue-${String(g.i.issue)}`)));
    const head = await ctx.use(attempt(git.head(g.i.worktree)));
    if (count.kind === 'failed' || remote.kind === 'failed' || head.kind === 'failed') {
      return failed('git: the commits of the branch cannot be read');
    }
    const behind = remote.value !== undefined && remote.value !== head.value;
    return count.value > 0 || behind ? { kind: 'ok' } : { kind: 'nothing-to-push' };
  });
}

function remoteMoved(g: Gate): Op<Step> {
  return op('gate-remote-moved')(async (ctx) => {
    const { git } = g.d;
    const branch = `issue-${String(g.i.issue)}`;
    const remote = await ctx.use(attempt(git.remoteHead(branch)));
    if (remote.kind === 'failed') return failed(`git: ${remote.error.message}`);
    if (remote.value === undefined) return { kind: 'ok' };
    const fetched = await ctx.use(attempt(git.fetch()));
    if (fetched.kind === 'failed') return failed(`git fetch: ${fetched.error.message}`);
    const ran = await ctx.use(
      runOf(g, 'remote-moved', [
        'git',
        'rev-list',
        '--no-merges',
        `HEAD..origin/${branch}`,
        '--not',
        'origin/main',
      ]),
    );
    const foreign = ran.stdout.split(/\r?\n/u).filter((line) => line.trim() !== '');
    if (ran.code === 0 && foreign.length > 0)
      return failed(`foreign-commits: ${foreign.join(' ')}`);
    const moved = await ctx.use(attempt(git.countCommits(g.i.worktree, `HEAD..origin/${branch}`)));
    if (moved.kind === 'failed' || moved.value === 0) return { kind: 'ok' };
    const merged = await ctx.use(attempt(git.merge(g.i.worktree, `origin/${branch}`, 'no-edit')));
    if (merged.kind === 'ok' && merged.value === 'merged') return { kind: 'ok' };
    await ctx.use(attempt(git.abortMerge(g.i.worktree)));
    return followUp('remote-moved', `the remote branch moved: merge origin/${branch} and resolve`, [
      ran.log,
    ]);
  });
}

function groupsOf(ran: Ran): readonly GroupLine[] {
  return parsePreflight(ran.stdout);
}

function rerunTimedOut(g: Gate, ran: Ran, group: string): Op<boolean> {
  return op('gate-rerun-timed-out')(async (ctx) => {
    const files = timedOutSpecs(groupLogOf(ran.stdout, group));
    if (files.length === 0) return false;
    const rerun = await ctx.use(
      runOf(g, `rerun-${group}`, [
        'node',
        `${g.i.mainClone}/node_modules/@rstest/core/bin/rstest.js`,
        'run',
        ...files,
      ]),
    );
    return rerun.code === 0;
  });
}

function repositoryLint(g: Gate): Op<boolean> {
  return op('gate-repository-lint')(async (ctx) => {
    const file = path.join(g.i.worktree, PREFLIGHT_LOG_DIR, 'repository.log');
    const text = await ctx.use(attempt(g.d.readText(file)));
    const log = text.kind === 'ok' && text.value !== undefined ? text.value : '';
    if (changedLintCounted(log)) return changedLintPassed(log);
    const own = await ctx.use(runOf(g, 'changed-lint', CHANGED_LINT_COMMAND));
    return own.code === 0 && changedLintPassed(own.stdout);
  });
}

function settledGroups(g: Gate, ran: Ran): Op<readonly GroupLine[]> {
  return op('gate-settled-groups')(async (ctx) => {
    let groups = groupsOf(ran);
    for (const line of groups.filter((entry) => !entry.ok)) {
      if (await ctx.use(rerunTimedOut(g, ran, line.name))) {
        groups = groups.map((entry) => (entry.name === line.name ? { ...entry, ok: true } : entry));
      }
    }
    return groups;
  });
}

function redFailuresOutside(g: Gate, ran: Ran): Op<readonly string[]> {
  return op('gate-red-failures-outside')(async (ctx) => {
    const file = path.join(g.i.worktree, PREFLIGHT_LOG_DIR, 'affected.log');
    const read = await ctx.use(attempt(g.d.readText(file)));
    const log =
      read.kind === 'ok' && read.value !== undefined
        ? read.value
        : groupLogOf(ran.stdout, 'affected');
    const failing = failedSpecs(log);
    if (failing.length === 0) return [];
    const changed = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    if (changed.kind === 'failed') return failing;
    const files = changed.value.split(/\r?\n/u).filter((line) => line.trim() !== '');
    return failing.filter((spec) => !files.some((name) => sameSpec(spec, name)));
  });
}

function preflight(g: Gate): Op<Step> {
  return op('gate-preflight')(async (ctx) => {
    const ran = await ctx.use(runOf(g, 'preflight', ['pnpm', 'preflight']));
    if (groupsOf(ran).length === 0) return failed('gate-output: preflight printed no group line');
    const groups = await ctx.use(settledGroups(g, ran));
    const verdict = preflightVerdict(g.i.state, groups, g.i.expectedRedFailures);
    if (verdict.kind === 'fail') {
      const file = groupLogFileOf(ran.stdout, verdict.group);
      return followUp('preflight', `the group ${verdict.group} failed`, [
        ran.log,
        ...(file === undefined ? [] : [file]),
      ]);
    }
    if (!(await ctx.use(repositoryLint(g)))) {
      return followUp('preflight', 'changed-lint did not report 0 findings', [ran.log]);
    }
    if (verdict.kind !== 'red-check') return { kind: 'ok' };
    const outside = await ctx.use(redFailuresOutside(g, ran));
    return outside.length === 0
      ? { kind: 'ok' }
      : followUp(
          'preflight',
          `the group affected failed in specs that the RED commits did not change: ${outside.join(', ')}`,
          [ran.log],
        );
  });
}

function plain(g: Gate, name: GateName, command: Command): Op<Step> {
  return op('gate-plain')(async (ctx) => {
    const ran = await ctx.use(runOf(g, name, command));
    return ran.code === 0
      ? { kind: 'ok' }
      : followUp(name, `${name} exited with ${String(ran.code)}`, [ran.log]);
  });
}

function cleanRoom(g: Gate): Op<Step> {
  return op('gate-clean-room')(async (ctx) => {
    const command = g.i.commands.cleanRoom.map((word) =>
      word.replaceAll('{mainClone}', g.i.mainClone),
    );
    const ran = await ctx.use(runOf(g, 'clean-room', command));
    return ran.code === 0 && cleanRoomPassed(ran.stdout)
      ? { kind: 'ok' }
      : followUp('clean-room', 'the clean room check did not print 0 shared lines', [ran.log]);
  });
}

function unreadReason(output: string): string {
  const at = output.indexOf(`${RED_SCOPE_UNREAD}: `);
  if (at === -1) return RED_SCOPE_UNREAD;
  const line = output.slice(at).split(/\r?\n/u)[0] ?? RED_SCOPE_UNREAD;
  return line.trimEnd();
}

function redScopeEnv(i: GateInput, token: string): Environment {
  return {
    GITHUB_TOKEN: token,
    GITHUB_REPOSITORY: i.repository,
    GITHUB_HEAD_REF: i.pull?.branch ?? `issue-${String(i.issue)}`,
    PR_BODY: i.pull?.body ?? `Closes #${String(i.issue)}`,
  };
}

function redScope(g: Gate, head: string): Op<Step> {
  return op('gate-red-scope')(async (ctx) => {
    const token = await ctx.use(attempt(g.i.token()));
    if (token.kind === 'failed') return failed(`gate-token: ${token.error.message}`);
    const extra = redScopeEnv(g.i, token.value);
    const [program = '', first = '', ...rest] = g.i.commands.redScope;
    const command = [program, '--conditions=@better-effect/source', first, ...rest, head];
    const ran = await ctx.use(runOf(g, 'red-scope', command, extra, g.i.mainClone));
    const output = `${ran.stdout}\n${ran.stderr}`;
    const unread = output.includes(RED_SCOPE_UNREAD);
    return ran.code === 0 && !unread
      ? { kind: 'ok' }
      : followUp('red-scope', unread ? unreadReason(output) : 'the red scope check failed', [
          ran.log,
        ]);
  });
}

function gateStep(g: Gate, name: GateName, head: string): Op<Step> {
  switch (name) {
    case 'clean-tree':
      return cleanTree(g);
    case 'has-commits':
      return hasCommits(g);
    case 'remote-moved':
      return remoteMoved(g);
    case 'preflight':
      return preflight(g);
    case 'red-lint-types':
      return plain(g, name, [
        'pnpm',
        'nx',
        'affected',
        '-t',
        'lint,typecheck,build',
        '--base=origin/main',
      ]);
    case 'clean-room':
      return cleanRoom(g);
    case 'red-scope':
      return redScope(g, head);
    case 'vocabulary':
      return plain(g, name, [
        'pnpm',
        'nx',
        'run-many',
        '-t',
        'vocabulary',
        '-p',
        'tools',
        '--output-style=static',
      ]);
    default:
      return name satisfies never;
  }
}

export function runGates(d: GateDeps, i: GateInput): Op<GateResult, StateError> {
  return op<{ errors: StateError }>('run-gates')(async (ctx) => {
    const g: Gate = { d, i, env: gateEnv(d.env, i.mainClone, i.commands.cacheFolder, d.denied) };
    for (const name of gatesOf(i.state)) {
      const head = await ctx.use(attempt(d.git.head(i.worktree)));
      if (head.kind === 'failed') return { kind: 'failed', cause: `git: ${head.error.message}` };
      const step = await ctx.use(gateStep(g, name, head.value));
      if (i.stopped()) return { kind: 'failed', cause: 'stopped-by-a-person' };
      if (step.kind !== 'ok') return step;
    }
    const head = await ctx.use(attempt(d.git.head(i.worktree)));
    return head.kind === 'ok'
      ? { kind: 'pass', head: head.value }
      : { kind: 'failed', cause: `git: ${head.error.message}` };
  });
}

export function sessionPushCheck(
  git: GitPort,
  i: {
    readonly issue: number;
    readonly worktree: string;
    readonly baseSha: string;
    readonly directorHead: string;
  },
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('session-push-check')(async (ctx) => {
    const remote = await ctx.use(attempt(git.remoteHead(`issue-${String(i.issue)}`)));
    const own = await ctx.use(attempt(git.ownCommits(i.worktree, i.baseSha)));
    if (remote.kind === 'failed' || own.kind === 'failed') return undefined;
    return sessionPushed({
      remoteHead: remote.value,
      runCommits: own.value,
      directorHead: i.directorHead,
    });
  });
}
