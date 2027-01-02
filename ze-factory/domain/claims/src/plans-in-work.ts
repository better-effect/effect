import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { baseState, candidates, startedOrder } from '@better-effect/tools-pick';
import type { Board, Details } from '@better-effect/tools-pick';
import type { FlowConfig } from '@better-effect/zf-model';
import { flowLoadOf, flowStateOf, fullLevelOf } from './flow-cap.ts';
import type { FlowState } from './flow-cap.ts';

export interface FlowRead {
  readonly board: Board;
  readonly details: Details;
  readonly config: FlowConfig | undefined;
  readonly width?: number | undefined;
}

export function readFlowState({ board, details, config, width }: FlowRead): Op<FlowState> {
  return op('read-flow-state')(async (ctx) => {
    const load = flowLoadOf(board);
    const held = candidates(board, undefined).filter(
      ({ state, pull, priority }) =>
        baseState(state) === 'plan' &&
        pull === undefined &&
        fullLevelOf(priority, load, config) !== undefined,
    );
    if (held.length === 0) return flowStateOf(board, config);
    const { progress } = await ctx.use(startedOrder(held, details, width));
    const returned = [...progress].filter(([, found]) => found === 'returned');
    return flowStateOf(board, config, new Set(returned.map(([issue]) => issue)));
  });
}
