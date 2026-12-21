import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Command, Environment, StateError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { cachedStep } from './gate-cache.ts';
import { cleanRoomCommandOf } from './clean-room-command.ts';
import {
  CHANGED_LINT_COMMAND,
  RED_LINT_TYPES_COMMAND,
  RED_SCOPE_UNREAD,
  VOCABULARY_COMMAND,
  changedLintPassed,
  cleanRoomPassed,
  gateEnv,
  gatesOf,
  sessionPushed,
} from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';
import { LINT_NOT_ZERO, preflight } from './gate-preflight.ts';
import { failed, followUp, runOf } from './gate-run.ts';
import type { Gate } from './gate-run.ts';
import type { GateDeps, GateInput, GateResult, Step } from './gate-types.ts';

export type { GateCommands, GateDeps, GateInput, GateResult } from './gate-types.ts';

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
      runOf(
        g,
        'remote-moved',
        ['git', 'rev-list', '--no-merges', `HEAD..origin/${branch}`, '--not', 'origin/main'],
        { heavy: false },
      ),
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

function changedLint(g: Gate): Op<Step> {
  return op('gate-changed-lint')(async (ctx) => {
    const ran = await ctx.use(runOf(g, 'changed-lint', CHANGED_LINT_COMMAND, { heavy: true }));
    return ran.code === 0 && changedLintPassed(ran.stdout)
      ? { kind: 'ok' }
      : followUp('changed-lint', LINT_NOT_ZERO, [ran.log]);
  });
}

function plain(g: Gate, name: GateName, command: Command): Op<Step> {
  return op('gate-plain')(async (ctx) => {
    const ran = await ctx.use(runOf(g, name, command, { heavy: true }));
    return ran.code === 0
      ? { kind: 'ok' }
      : followUp(name, `${name} exited with ${String(ran.code)}`, [ran.log]);
  });
}

function cleanRoom(g: Gate): Op<Step> {
  return op('gate-clean-room')(async (ctx) => {
    const command = await ctx.use(cleanRoomCommandOf(g.i, g.d.exists));
    const ran = await ctx.use(runOf(g, 'clean-room', command, { heavy: true }));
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
    const ran = await ctx.use(
      runOf(g, 'red-scope', command, { heavy: false, env: extra, cwd: g.i.mainClone }),
    );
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
    case 'changed-lint':
      return changedLint(g);
    case 'red-lint-types':
      return plain(g, name, RED_LINT_TYPES_COMMAND);
    case 'clean-room':
      return cleanRoom(g);
    case 'red-scope':
      return redScope(g, head);
    case 'vocabulary':
      return plain(g, name, VOCABULARY_COMMAND);
    default:
      return name satisfies never;
  }
}

export function runGates(d: GateDeps, i: GateInput): Op<GateResult, StateError> {
  return op<{ errors: StateError }>('run-gates')(async (ctx) => {
    const g: Gate = { d, i, env: gateEnv(d.env, i.mainClone, i.commands.cacheFolder, d.denied) };
    const notes: string[] = [];
    for (const name of gatesOf(i.state)) {
      const head = await ctx.use(attempt(d.git.head(i.worktree)));
      if (head.kind === 'failed') return { kind: 'failed', cause: `git: ${head.error.message}` };
      const found = await ctx.use(cachedStep(g, name, head.value, gateStep(g, name, head.value)));
      if (i.stopped()) return { kind: 'failed', cause: 'stopped-by-a-person' };
      if (found.step.kind !== 'ok') return found.step;
      if (found.note !== undefined) notes.push(found.note);
    }
    const head = await ctx.use(attempt(d.git.head(i.worktree)));
    return head.kind === 'ok'
      ? { kind: 'pass', head: head.value, notes }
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
