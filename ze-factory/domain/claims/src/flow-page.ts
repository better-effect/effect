import { candidates, claimRef } from '@better-effect/tools-pick';
import type { Board, Pick, Worker } from '@better-effect/tools-pick';
import type { Skip } from '@better-effect/zf-model';
import { atMaxPrs, flowWalk } from './flow-cap.ts';
import type { FlowState } from './flow-cap.ts';

export interface StoppedLine {
  readonly line: Pick;
  readonly skip: Skip;
}

export interface FlowPage {
  readonly board: Board;
  readonly limit: number;
  readonly stopped: readonly StoppedLine[];
}

function stoppedOf(board: Board, worker: Worker, flow: FlowState): readonly StoppedLine[] {
  return candidates(board, worker).flatMap((item) => {
    if (board.claimRefs.has(claimRef(item.state, item.issue.number))) return [];
    const line: Pick = {
      number: item.issue.number,
      state: item.state,
      priority: item.priority,
      pull: item.pull?.number,
      title: item.issue.title,
      hint: '',
    };
    const check = flowWalk(line, flow);
    return check.kind === 'stop' ? [{ line, skip: check.skip }] : [];
  });
}

function pageOf(board: Board, flow: FlowState, limit: number): number {
  if (atMaxPrs(flow.load, flow.started, flow.config)) return Number.MAX_SAFE_INTEGER;
  const { latestFirst, startedFirst } = flow.config;
  return latestFirst === true || startedFirst === true
    ? Math.max(limit, board.pulls.length)
    : limit;
}

export function flowPage(board: Board, worker: Worker, flow: FlowState, limit: number): FlowPage {
  const stopped = stoppedOf(board, worker, flow);
  const closed = new Set(stopped.map((each) => each.line.number));
  return {
    stopped,
    limit: pageOf(board, flow, limit),
    board:
      closed.size === 0
        ? board
        : { ...board, issues: board.issues.filter((issue) => !closed.has(issue.number)) },
  };
}
