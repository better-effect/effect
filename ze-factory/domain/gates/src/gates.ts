import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Environment, StateError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { cachedStep } from './gate-cache.ts';
import type { Cached } from './gate-cache.ts';
import {
  faultOf,
  missingToolFault,
  toolFault,
  verdictLess,
  runnerFaultCause,
} from './gate-fault.ts';
import { apiReport, redRepository } from './gate-ci.ts';
import { repositoryGate } from './gate-repository.ts';
import { executedOf } from './gate-executed.ts';
import type { RemoteVerdict } from './gate-executed.ts';
import { closedFolders } from './gate-closed-folders.ts';
import { frozenPaths } from './gate-frozen.ts';
import { lintTypes, plain, redLintTypes } from './gate-plain.ts';
import { branchOf, hasCommits, mainMerge, remoteMoved } from './gate-remote.ts';
import { transientText, unreachable, waitsOf } from './gate-remote-retry.ts';
import { mainCloneCommandOf } from './main-clone-command.ts';
import {
  RED_SCOPE_UNREAD,
  RED_SCOPE_VERDICT,
  SKIPPED_CLEAN_ROOM,
  VOCABULARY_COMMAND,
  cleanRoomCount,
  gateEnv,
  gateOwnEnv,
  gatesFor,
  sessionPushed,
} from './gate-parse.ts';
import type { GateName, RunGateName } from './gate-parse.ts';
import { repeatedFailure, rememberFailure } from './gate-failure-memory.ts';
import { preflight } from './gate-preflight.ts';
import { firstFound, lanePlanOf } from './gate-lanes.ts';
import { redOnly } from './gate-red-only.ts';
import { testIds } from './gate-test-ids.ts';
import { treeLock } from './gate-tree-lock.ts';
import { RED_SCOPE_UNREAD_EXIT, findingOf } from './gate-findings.ts';
import { failed, followUp, runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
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

const CLEAN_ROOM_REMOTE: RemoteVerdict = Object.freeze({
  failed: (log: string) => (cleanRoomCount(log) ?? 0) > 0,
  passed: 'clean-room: 0 shared lines\n',
  name: 'clean-room',
});

function cleanRoom(g: Gate): Op<Step> {
  return op('gate-clean-room')(async (ctx) => {
    const made = await ctx.use(mainCloneCommandOf(g.i.commands.cleanRoom, g.i, g.d.exists));
    if (made.kind === 'missing') return missingToolFault('clean-room', made.path);
    const ran = await ctx.use(
      executedOf(g, 'clean-room', made.command, { verdict: CLEAN_ROOM_REMOTE }),
    );
    const fault = faultOf('clean-room', ran);
    if (fault !== undefined) return fault;
    if (ran.stdout.includes(SKIPPED_CLEAN_ROOM)) {
      return toolFault(
        'clean-room',
        'the check was skipped: the upstream folder of the main clone is missing',
      );
    }
    const count = cleanRoomCount(ran.stdout);
    if (count === undefined) return verdictLess('clean-room', ran);
    if (count > 0) {
      return followUp('clean-room', `the clean room check found ${String(count)} shared lines`, [
        ran.log,
      ]);
    }
    return ran.code === 0
      ? { kind: 'ok' }
      : toolFault('clean-room', `exited with ${String(ran.code)} after it printed 0 shared lines`);
  });
}

function unreadReason(output: string): string {
  const at = output.indexOf(`${RED_SCOPE_UNREAD}: `);
  if (at === -1) return RED_SCOPE_UNREAD;
  const line = output.slice(at).split(/\r?\n/u)[0] ?? RED_SCOPE_UNREAD;
  return line.trimEnd();
}

const PLAN_FACT: Readonly<RegExp> = Object.freeze(
  /no VERDICT: APPROVED|no PLAN READY comment|newest plan-review verdict is CHANGES_REQUESTED|was edited at .+ after the approving verdict|has no "Closes #<n>" line|closes more than one issue|does not match "Closes #|pages of comments/u,
);

function redScopeEnv(i: GateInput, branch: string, token: string): Environment {
  return {
    GITHUB_TOKEN: token,
    GITHUB_REPOSITORY: i.repository,
    GITHUB_HEAD_REF: branch,
    PR_BODY: i.pull?.body ?? `Closes #${String(i.issue)}`,
  };
}

const RED_SCOPE_LINE = 'red-scope: ';
const OUTSIDE_LINE = 'files outside RED scope';
const RED_SCOPE_SHOWN = 8;
const RED_SCOPE_WIDTH = 200;

export function redScopeWhy(stdout: string): string {
  const all = stdout.split(/\r?\n/u).map((line) => line.trim());
  const outside = all.findIndex((line) => line.includes(OUTSIDE_LINE));
  const paths = outside < 0 ? [] : all.slice(outside, all.indexOf('', outside) >>> 0);
  const lines = [...paths, ...all.filter((line) => line.startsWith(RED_SCOPE_LINE))];
  if (lines.length === 0) return 'the red scope check failed';
  const shown = lines.slice(0, RED_SCOPE_SHOWN).map((line) => line.slice(0, RED_SCOPE_WIDTH));
  const more = lines.length - shown.length;
  return `the red scope check failed: ${shown.join(' | ')}${more > 0 ? ` | and ${String(more)} more in the log` : ''}`;
}

function redScopeStep(ran: Ran): Step {
  const output = `${ran.stdout}\n${ran.stderr}`;
  const unread = output.includes(RED_SCOPE_UNREAD);
  if (ran.code === 0 && !unread) return { kind: 'ok' };
  if (!unread && !RED_SCOPE_VERDICT.test(ran.stdout)) return verdictLess('red-scope', ran);
  const reason = unread ? unreadReason(output) : redScopeWhy(ran.stdout);
  if (unread && !PLAN_FACT.test(reason)) return toolFault('red-scope', reason);
  return followUp('red-scope', reason, [ran.log], unread ? RED_SCOPE_UNREAD_EXIT : undefined);
}

function redScopeRun(g: Gate, head: string): Op<Ran | Step> {
  return op('gate-red-scope-run')(async (ctx) => {
    const token = await ctx.use(attempt(g.i.token()));
    if (token.kind === 'failed') return failed(`gate-token: ${token.error.message}`);
    const extra = redScopeEnv(g.i, branchOf(g), token.value);
    const command = [...g.i.commands.redScope, head];
    const waits = waitsOf(g.d);
    for (let at = 0; ; at += 1) {
      const ran = await ctx.use(
        runOf(g, 'red-scope', command, { heavy: false, env: extra, cwd: g.i.mainClone }),
      );
      const wait = waits[at];
      const output = `${ran.stdout}\n${ran.stderr}`;
      const transient = output.includes(RED_SCOPE_UNREAD) && transientText(unreadReason(output));
      if (!transient || wait === undefined) return ran;
      await ctx.sleep(wait);
    }
  });
}

function redScope(g: Gate, head: string): Op<Step> {
  return op('gate-red-scope')(async (ctx) => {
    const ran = await ctx.use(redScopeRun(g, head));
    if ('kind' in ran) return ran;
    const fault = faultOf('red-scope', ran);
    if (fault !== undefined) return fault;
    const output = `${ran.stdout}\n${ran.stderr}`;
    const reason = unreadReason(output);
    if (output.includes(RED_SCOPE_UNREAD) && transientText(reason)) {
      return unreachable('red-scope', reason);
    }
    return redScopeStep(ran);
  });
}

const STEPS: Readonly<Record<RunGateName, (g: Gate, head: string) => Op<Step>>> = Object.freeze({
  'clean-tree': (g) => cleanTree(g),
  'has-commits': (g) => hasCommits(g),
  'remote-moved': (g) => remoteMoved(g),
  'main-merge': (g) => mainMerge(g),
  'closed-folders': (g) => closedFolders(g),
  'test-ids': (g) => testIds(g),
  'frozen-paths': (g) => frozenPaths(g),
  preflight: (g) => preflight(g),
  'red-proof': (g) => redOnly(g),
  'red-lint-types': (g) => redLintTypes(g),
  'lint-types': (g) => lintTypes(g),
  'clean-room': (g) => cleanRoom(g),
  'api-report': (g) => apiReport(g),
  'red-repository': (g) => redRepository(g),
  'red-coverage': (g) => repositoryGate(g, 'red-coverage'),
  'green-repository': (g) => repositoryGate(g, 'green-repository'),
  'repo-checks': (g) => repositoryGate(g, 'repo-checks'),
  'red-scope': (g, head) => redScope(g, head),
  vocabulary: (g) => plain(g, 'vocabulary', VOCABULARY_COMMAND),
});

function gateStep(g: Gate, name: RunGateName, head: string): Op<Step> {
  return STEPS[name](g, head);
}

interface Round {
  readonly g: Gate;
  readonly name: RunGateName;
  readonly head: string;
  readonly first: boolean;
}

function roundOf(r: Round): Op<Cached> {
  return op('gate-round')(async (ctx) => {
    if (r.name !== 'clean-tree' && r.first) {
      const repeated = await ctx.use(repeatedFailure(r.g, r.head));
      if (repeated !== undefined) return { step: repeated, note: undefined };
    }
    const found = await ctx.use(cachedStep(r.g, r.name, r.head, gateStep(r.g, r.name, r.head)));
    if (found.step.kind === 'follow-up' && r.name !== 'clean-tree' && found.repeated !== true) {
      await ctx.use(rememberFailure(r.g, r.head, found.step, found.key));
    }
    return found;
  });
}

function movedFollowUp(gate: GateName, from: string, to: string): GateResult {
  const what = `The worktree head moved while the gate ran: ${from.slice(0, 7)} to ${to.slice(0, 7)}. Stop every process that still commits, commit your work, then write the result again.`;
  return { kind: 'follow-up', gate, findings: [findingOf(what)] };
}

interface Progress {
  started: string | undefined;
  last: GateName | undefined;
  first: boolean;
}

function movedAt(progress: Progress, head: string): GateResult | undefined {
  const { started, last } = progress;
  return started !== undefined && last !== undefined && head !== started
    ? movedFollowUp(last, started, head)
    : undefined;
}

function settled(
  found: { readonly step: Step; readonly note: string | undefined },
  notes: string[],
): GateResult | undefined {
  if (found.step.kind === 'failed') {
    return { kind: 'failed', cause: runnerFaultCause(found.step.cause) };
  }
  if (found.step.kind !== 'ok') return found.step;
  if (found.note !== undefined) notes.push(found.note);
  if (found.step.notes !== undefined) notes.push(...found.step.notes);
  return undefined;
}

interface Walk {
  readonly progress: Progress;
  readonly notes: string[];
}

function headRead(g: Gate): Op<{ readonly sha: string } | GateResult> {
  return op('gate-head-read')(async (ctx) => {
    const head = await ctx.use(attempt(g.d.git.head(g.i.worktree)));
    return head.kind === 'ok'
      ? { sha: head.value }
      : { kind: 'failed', cause: runnerFaultCause(`git: ${head.error.message}`) };
  });
}

function inSeries(g: Gate, names: readonly RunGateName[], walk: Walk): Op<GateResult | undefined> {
  const { progress, notes } = walk;
  return op('gate-series')(async (ctx) => {
    for (const name of names) {
      const head = await ctx.use(headRead(g));
      if ('kind' in head) return head;
      const moved = movedAt(progress, head.sha);
      if (moved !== undefined) return moved;
      progress.started ??= head.sha;
      const found = await ctx.use(roundOf({ g, name, head: head.sha, first: progress.first }));
      progress.first &&= name === 'clean-tree';
      progress.last = name;
      if (g.i.stopped()) return { kind: 'failed', cause: 'stopped-by-a-person' };
      const ended = settled(found, notes);
      if (ended !== undefined) return ended;
    }
    return undefined;
  });
}

function besideEachOther(
  g: Gate,
  lanes: readonly (readonly RunGateName[])[],
  walk: Walk,
): Op<GateResult | undefined> {
  return op('gate-lanes')(async (ctx) => {
    const walks = lanes.map((names): { readonly names: typeof names; readonly own: Walk } => ({
      names,
      own: { progress: { ...walk.progress }, notes: [] },
    }));
    const ended = await ctx.use(firstFound(walks.map(({ names, own }) => inSeries(g, names, own))));
    walk.notes.push(...walks.flatMap(({ own }) => own.notes));
    walk.progress.last = lanes.at(-1)?.at(-1) ?? walk.progress.last;
    return ended;
  });
}

function gateRounds(d: GateDeps, i: GateInput): Op<GateResult, StateError> {
  return op<{ errors: StateError }>('gate-rounds')(async (ctx) => {
    const { before, lanes } = lanePlanOf(gatesFor(i.state, i.localGates), d.lanes);
    const g: Gate = {
      d,
      i,
      env: gateEnv(d.env, i.mainClone, i.commands.cacheFolder, d.denied),
      ownEnv: gateOwnEnv(i.mainClone, i.commands.cacheFolder),
      facts: { mainFetched: false },
      ...(lanes.length === 0 ? {} : { tree: treeLock() }),
    };
    const progress: Progress = { started: undefined, last: undefined, first: true };
    const walk: Walk = { progress, notes: [] };
    const ended =
      (await ctx.use(inSeries(g, before, walk))) ??
      (await ctx.use(besideEachOther(g, lanes, walk)));
    if (ended !== undefined) return ended;
    const head = await ctx.use(headRead(g));
    if ('kind' in head) return head;
    return movedAt(progress, head.sha) ?? { kind: 'pass', head: head.sha, notes: walk.notes };
  });
}

export function runGates(d: GateDeps, i: GateInput): Op<GateResult, StateError> {
  return op<{ errors: StateError }>('run-gates')(async (ctx) => {
    const result = await ctx.use(gateRounds(d, i));
    if (d.remote !== undefined) {
      await ctx.use(d.remote.executor.close({ stage: i.state, issue: i.issue }));
    }
    return result;
  });
}

export function sessionPushCheck(
  git: GitPort,
  i: {
    readonly issue: number;
    readonly branch?: string | undefined;
    readonly worktree: string;
    readonly baseSha: string;
    readonly directorHead: string;
  },
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('session-push-check')(async (ctx) => {
    const remote = await ctx.use(attempt(git.remoteHead(i.branch ?? `issue-${String(i.issue)}`)));
    const own = await ctx.use(attempt(git.ownCommits(i.worktree, i.baseSha)));
    if (remote.kind === 'failed' || own.kind === 'failed') return undefined;
    return sessionPushed({
      remoteHead: remote.value,
      runCommits: own.value,
      directorHead: i.directorHead,
    });
  });
}
