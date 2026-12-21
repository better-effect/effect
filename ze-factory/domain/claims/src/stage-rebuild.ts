import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Board } from '@better-effect/zf-model';
import { closedIssueOf, copyStageLogged, stageRepairOf } from '@better-effect/zf-process-rules';
import type { CandidatePorts } from './candidate-ports.ts';

export const STAGE_REBUILD_CAP = 5;

export interface StageDrift {
  readonly issue: number;
  readonly pull: number;
  readonly key: string;
}

export function stageKeysOf(board: Board): readonly StageDrift[] {
  const drifts: StageDrift[] = [];
  for (const pull of board.pulls.toSorted((a, b) => a.number - b.number)) {
    const issueNumber = closedIssueOf(pull.body);
    const issue = board.issues.find((each) => each.number === issueNumber);
    if (issueNumber === undefined || issue === undefined) continue;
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

export function rebuildStageViews(
  ports: Pick<CandidatePorts, 'tracker' | 'log' | 'memory'>,
  board: Board,
): Op<void> {
  return op('rebuild-stage-views')(async (ctx) => {
    const { memory } = ports;
    const held = new Set(stageKeysOf(board).map((drift) => drift.key));
    for (const key of memory.stageSeen) {
      if (!held.has(key)) memory.stageSeen.delete(key);
    }
    for (const drift of stageDriftOf(board, memory.stageSeen).slice(0, STAGE_REBUILD_CAP)) {
      const end = await ctx.use(
        copyStageLogged(
          { tracker: ports.tracker, log: ports.log },
          { issue: drift.issue, pull: drift.pull, source: 'rebuild' },
        ),
      );
      if (end !== undefined) memory.stageSeen.add(drift.key);
    }
  });
}
