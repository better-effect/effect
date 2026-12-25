import { timeout } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { mayOf } from '@better-effect/zf-ports';
import { errorMessage } from '@better-effect/kernel/guards';
import { issueOfPull, pullsByIssue } from '@better-effect/tools-pick';
import type { Board } from '@better-effect/zf-model';
import { copyStageLogged, stageRepairOf } from '@better-effect/zf-process-rules';
import type { CandidatePorts } from './candidate-ports.ts';

export const STAGE_REBUILD_CAP = 5;
export const STAGE_RETRY_BASE_MS = 600_000;
export const STAGE_RETRY_MAX_MS = 21_600_000;
export const STAGE_REBUILD_LIMIT_MS = 30_000;
export const STAGE_BUSY_CAP = 1;
export const STAGE_BUSY_LIMIT_MS = 5000;
export const STAGE_REBUILD_EVERY_MS = 600_000;

type RebuildPorts = Pick<CandidatePorts, 'tracker' | 'log' | 'memory' | 'clock'>;

export interface StageDrift {
  readonly issue: number;
  readonly pull: number;
  readonly key: string;
}

export function stageKeysOf(board: Board): readonly StageDrift[] {
  const drifts: StageDrift[] = [];
  const chosen = new Set(pullsByIssue(board.pulls).values());
  for (const pull of board.pulls.toSorted((a, b) => a.number - b.number)) {
    const issueNumber = issueOfPull(pull);
    const issue = board.issues.find((each) => each.number === issueNumber);
    if (issueNumber === undefined || issue === undefined || !chosen.has(pull)) continue;
    if (stageRepairOf(issue.labels, pull.labels ?? []).kind === 'none') continue;
    drifts.push({
      issue: issueNumber,
      pull: pull.number,
      key: `${String(pull.number)}@${pull.updatedAt ?? ''}#${String(issueNumber)}@${issue.updatedAt ?? ''}`,
    });
  }
  return drifts;
}

export function stageDriftOf(board: Board, seen: ReadonlySet<string>): readonly StageDrift[] {
  return stageKeysOf(board).filter((drift) => !seen.has(drift.key));
}

export function stageRetryMs(count: number): number {
  return Math.min(STAGE_RETRY_BASE_MS * 2 ** Math.max(0, count - 1), STAGE_RETRY_MAX_MS);
}

function failedAgain(ports: RebuildPorts, key: string): void {
  const count = (ports.memory.stageFailed.get(key)?.count ?? 0) + 1;
  ports.memory.stageFailed.set(key, {
    count,
    nextTryAt: ports.clock.now() + stageRetryMs(count),
  });
}

function rebuildPass(ports: RebuildPorts, board: Board, cap: number): Op<void> {
  return op('rebuild-stage-pass')(async (ctx) => {
    const { memory } = ports;
    const held = new Set(stageKeysOf(board).map((drift) => drift.key));
    for (const key of memory.stageSeen) {
      if (!held.has(key)) memory.stageSeen.delete(key);
    }
    for (const key of memory.stageFailed.keys()) {
      if (!held.has(key)) memory.stageFailed.delete(key);
    }
    const now = ports.clock.now();
    const open = stageDriftOf(board, memory.stageSeen).filter(
      (drift) => (memory.stageFailed.get(drift.key)?.nextTryAt ?? 0) <= now,
    );
    for (const drift of open.slice(0, cap)) {
      const end = await ctx.use(
        copyStageLogged(
          { tracker: mayOf(ports.tracker), log: ports.log },
          { issue: drift.issue, pull: drift.pull, source: 'rebuild' },
        ),
      );
      if (end === 'unsent') return;
      if (end === undefined) {
        failedAgain(ports, drift.key);
        return;
      }
      memory.stageSeen.add(drift.key);
      memory.stageFailed.delete(drift.key);
    }
  });
}

export function rebuildStageViews(
  ports: RebuildPorts,
  board: Board,
  limitMs: number = STAGE_REBUILD_LIMIT_MS,
  cap: number = STAGE_REBUILD_CAP,
): Op<void> {
  return op('rebuild-stage-views')(async (ctx) => {
    const ended = await ctx.use(settle(timeout(rebuildPass(ports, board, cap), limitMs)));
    switch (ended.kind) {
      case 'ok':
        return;
      case 'failure':
        ports.log.event({ event: 'stage-rebuild-timeout', detail: { limitMs } });
        return;
      case 'defect':
        ports.log.event({
          event: 'stage-rebuild-failed',
          detail: { message: errorMessage(ended.defect) },
        });
        return;
      case 'aborted':
        return panic(causeOf(ended));
      default:
        return ended satisfies never;
    }
  });
}
