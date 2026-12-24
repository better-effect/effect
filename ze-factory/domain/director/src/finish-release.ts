import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, withBudget, withReadBack } from '@better-effect/zf-model';
import { readOwner } from '@better-effect/zf-effects';
import type { ReleaseOutcome } from '@better-effect/zf-effects';
import type { StateError, TrackerError, ReleaseReason, RunRecord } from '@better-effect/zf-model';
import { headIsOnlyMainMerge } from '@better-effect/zf-worktrees';
import type { FinishDeps } from './finish-types.ts';
import { branchOf } from './finish-worktree.ts';
import { parseMarker, releasedLine } from '@better-effect/zf-process-rules';
import { patchSlot } from '@better-effect/zf-state';

export interface Unclean {
  readonly files: number;
  readonly unpushed: number;
  readonly broken: boolean;
  readonly paths: readonly string[];
}

export type SelfCheck =
  | { readonly kind: 'clean' }
  | { readonly kind: 'no-worktree' }
  | {
      readonly kind: 'not-clean';
      readonly lines: readonly string[];
      readonly unclean: Unclean | undefined;
    }
  | { readonly kind: 'could-not-run'; readonly lines: readonly string[] };

const SELF_CHECK_NOT_CLEAN = 1;
const SELF_ARG = '--self';
const TRACKED_ARG = '--tracked-only';
const MAIN_CLONE_ARG = '--main-clone';
export const SOURCE_CONDITION = '--conditions=@better-effect/source';
const NOT_READY: readonly string[] = Object.freeze(['not-clean', 'could-not-run']);
const CLEAN_REASONS: readonly ReleaseReason[] = Object.freeze(['done', 'handoff']);
const REVIEW_STAGES: readonly string[] = Object.freeze(['red-review', 'code-review']);
const NOT_CLEAN_HEAD = Object.freeze(/^worker-report: not clean\b/u);
const EXIT_LINE_MAX = 200;
const NOTE = Object.freeze(/^worker-report: (?!not clean\b|clean\b)\S/u);
const BROKEN = Object.freeze(/^ {2}git: \S/u);
const UNPUSHED = Object.freeze(/^ {2}commits not pushed: (\d+)$/u);
const FILES = Object.freeze(/^ {2}files not committed: (\d+)$/u);
const PATH = Object.freeze(/^ {4}\S/u);

export function needsClean(reason: ReleaseReason | undefined): boolean {
  return reason !== undefined && CLEAN_REASONS.includes(reason);
}

export function isReviewStage(state: string): boolean {
  return REVIEW_STAGES.includes(state);
}

function selfCommand(d: FinishDeps, run: RunRecord): readonly string[] {
  const [program = 'node', ...rest] = d.selfCheckCommand;
  const tracked = isReviewStage(run.state) ? [TRACKED_ARG] : [];
  return [program, SOURCE_CONDITION, ...rest, SELF_ARG, ...tracked, MAIN_CLONE_ARG, d.mainClone];
}

function countOf(pattern: RegExp, lines: readonly string[]): number | undefined {
  const found = lines.map((line) => pattern.exec(line)?.[1]).find((text) => text !== undefined);
  return found === undefined ? undefined : Number(found);
}

function reportLines(text: string): readonly string[] {
  const kept: string[] = [];
  let listing = false;
  for (const line of text.split(/\r?\n/u)) {
    const known = NOTE.test(line) || BROKEN.test(line) || UNPUSHED.test(line) || FILES.test(line);
    if (known || (listing && PATH.test(line))) kept.push(line);
    listing = FILES.test(line) || (listing && PATH.test(line));
  }
  return kept;
}

function uncleanOf(raw: readonly string[]): Unclean | undefined {
  const files = countOf(FILES, raw);
  const unpushed = countOf(UNPUSHED, raw);
  const broken = raw.some((line) => BROKEN.test(line));
  if (files === undefined && unpushed === undefined && !broken) return undefined;
  return {
    files: files ?? 0,
    unpushed: unpushed ?? 0,
    broken,
    paths: raw.filter((line) => PATH.test(line)).map((line) => line.trim()),
  };
}

function firstLineOf(text: string, pattern?: RegExp): string | undefined {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line !== '' && (pattern === undefined || pattern.test(line)));
}

function crashedOf(code: number, stdout: string, stderr: string): SelfCheck {
  const first =
    firstLineOf(`${stdout}\n${stderr}`, NOTE) ?? firstLineOf(stderr) ?? firstLineOf(stdout);
  const tail = first === undefined ? '' : `: ${first.slice(0, EXIT_LINE_MAX)}`;
  return { kind: 'could-not-run', lines: [`self-check exited ${String(code)}${tail}`] };
}

function notCleanOf(code: number, stdout: string, stderr: string): SelfCheck {
  const text = `${stdout}\n${stderr}`;
  const raw = reportLines(text);
  const reported = text.split(/\r?\n/u).some((line) => NOT_CLEAN_HEAD.test(line));
  const unclean = uncleanOf(raw);
  if (code !== SELF_CHECK_NOT_CLEAN || (!reported && unclean === undefined)) {
    return crashedOf(code, stdout, stderr);
  }
  const lines = raw.map((line) => line.trim());
  return {
    kind: 'not-clean',
    lines: lines.length > 0 ? lines : [`the self-check exited ${String(code)} and printed nothing`],
    unclean,
  };
}

function onlyUnpushed(check: SelfCheck): boolean {
  if (check.kind !== 'not-clean' || check.unclean === undefined) return false;
  const { files, broken, unpushed } = check.unclean;
  return files === 0 && !broken && unpushed > 0;
}

export function selfCheck(d: FinishDeps, run: RunRecord): Op<SelfCheck> {
  return op('self-check')(async (ctx) => {
    const path = run.worktree?.path;
    if (path === undefined) return { kind: 'no-worktree' };
    const listed = await ctx.use(attempt(d.git.worktrees()));
    if (listed.kind === 'ok' && !listed.value.some((entry) => entry.path === path)) {
      return { kind: 'no-worktree' };
    }
    const [command = 'node', ...args] = selfCommand(d, run);
    const ran = await ctx.use(attempt(d.exec({ command, args, cwd: path, timeout: 120_000 })));
    if (ran.kind === 'failed') {
      return { kind: 'could-not-run', lines: [`self-check could not run: ${ran.error.message}`] };
    }
    if (ran.value.code === 0) return { kind: 'clean' };
    const check = notCleanOf(ran.value.code, ran.value.stdout, ran.value.stderr);
    if (!onlyUnpushed(check)) return check;
    const branch = branchOf(run);
    return (await ctx.use(headIsOnlyMainMerge(d.git, { path, branch })))
      ? { kind: 'clean' }
      : check;
  });
}

export function selfCheckText(check: SelfCheck, commits: number): string {
  if (check.kind === 'clean') return 'clean';
  if (check.kind === 'no-worktree') return 'no worktree';
  if (check.kind === 'could-not-run') return `could not run: ${check.lines.join('; ')}`;
  const unpushed = commits > 0 ? `; commits not pushed: ${String(commits)}` : '';
  return `not clean: ${check.lines.join('; ')}${unpushed}`;
}

function agentOf(d: FinishDeps, slot: string): string {
  return d.state.get().slots.find((record) => record.slot === slot)?.agentId ?? slot;
}

function ownerRead(d: FinishDeps, run: RunRecord) {
  return attempt(withBudget(() => readOwner(d.tracker, run), { budgets: d.budgets, wait: d.wait }));
}

function releasedMarkerOf(
  d: FinishDeps,
  run: RunRecord,
  reason: ReleaseReason,
): Op<{ readonly id: number; readonly url: string } | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('released-read-back')(async (ctx) => {
    const read = await ctx.use(d.tracker.comments(run.issue));
    return read.find((comment) => {
      const marker = parseMarker(comment);
      return marker?.kind === 'released' && marker.run === run.runId && marker.reason === reason;
    });
  });
}

function postOnce(d: FinishDeps, run: RunRecord, reason: ReleaseReason, body: string): Op<boolean> {
  return op('post-released-once')(async (ctx) => {
    const posted = await ctx.use(
      attempt(
        withReadBack(
          () => d.tracker.postComment(run.issue, body),
          () => releasedMarkerOf(d, run, reason),
          { budgets: d.budgets, wait: d.wait },
        ),
      ),
    );
    return posted.kind === 'ok';
  });
}

function postReleased(
  d: FinishDeps,
  slot: string,
  run: RunRecord,
  reason: ReleaseReason,
): Op<boolean> {
  const body = releasedLine({
    stage: run.state,
    worker: agentOf(d, slot),
    leaseUntil: 'none',
    reason,
    run: run.runId,
  });
  return op('post-released')(async (ctx) => {
    const deleted = await ctx.use(
      attempt(
        withBudget(() => d.tracker.deleteRef(run.claimRef), { budgets: d.budgets, wait: d.wait }),
      ),
    );
    if (deleted.kind === 'failed') return false;
    return ctx.use(postOnce(d, run, reason, body));
  });
}

function markReleased(d: FinishDeps, slot: string, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('mark-released')(async (ctx) => {
    await ctx.use(
      patchSlot(d.state, slot, (record) =>
        record.run === null
          ? record
          : { ...record, run: { ...record.run, finish: { ...record.run.finish, released: true } } },
      ),
    );
    await ctx.use(d.attempts.clearItem(run.issue));
  });
}

export function releaseClaim(
  d: FinishDeps,
  slot: string,
  run: RunRecord,
  reason: ReleaseReason,
  allowUnclean = false,
): Op<ReleaseOutcome, StateError> {
  return op<{ errors: StateError }>('release-claim')(async (ctx) => {
    if (!allowUnclean && needsClean(reason)) {
      const check = await ctx.use(selfCheck(d, run));
      if (NOT_READY.includes(check.kind)) return 'not-clean';
    }
    const owner = await ctx.use(ownerRead(d, run));
    if (owner.kind === 'failed') return 'unknown';
    d.beatOf(slot)?.stop();
    if (owner.value.kind === 'lost') return 'lost';
    if (owner.value.kind === 'own' && !(await ctx.use(postReleased(d, slot, run, reason)))) {
      return 'unknown';
    }
    await ctx.use(markReleased(d, slot, run));
    return owner.value.kind === 'released' ? 'already' : 'released';
  });
}
