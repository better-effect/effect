import type { Op } from '@better-effect/core';
import { all, op, panic } from '@better-effect/core';
import { lintSources } from './lint.ts';
import type { LintLibrary } from './lint.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, CheckPreset, ProjectInfo } from '../types.ts';

export const DEFAULT_LANE_TIMEOUT = 300_000;

export const LANE_IDS_MESSAGE = 'runLanes needs lanes with known ids, each id once';

export type LaneId = 'eslint' | 'tsc';

export interface LaneContext {
  readonly project: ProjectInfo;
  readonly ports: Ports;
  readonly presets: readonly CheckPreset[];
  readonly airlockFolder: LintLibrary | undefined;
}

export interface LaneOutcome {
  readonly findings: readonly CheckFinding[];
  readonly warnings: readonly CheckFinding[];
  readonly files: number;
}

export interface CheckLane {
  readonly id: LaneId;
  readonly run: (context: LaneContext) => Op<LaneOutcome>;
}

export interface LaneResult {
  readonly id: LaneId;
  readonly outcome: LaneOutcome;
}

export const EMPTY_LANE: LaneOutcome = Object.freeze({
  findings: Object.freeze([]),
  warnings: Object.freeze([]),
  files: 0,
});

export const eslintLane: CheckLane = Object.freeze({
  id: 'eslint',
  run: (context: LaneContext) =>
    op('eslintLane')(async (ctx) =>
      ctx.use(
        lintSources(context.project.cwd, context.ports, context.presets, context.airlockFolder),
      ),
    ),
});

export const runLanes = (
  lanes: readonly CheckLane[],
  context: LaneContext,
): Op<readonly LaneResult[]> =>
  op('runLanes')(async (ctx): Promise<readonly LaneResult[]> => {
    const prepared: { readonly id: LaneId; readonly run: CheckLane['run'] }[] = [];
    const seen = new Set<LaneId>();
    for (const lane of lanes) {
      const id: unknown = lane.id;
      const run = lane.run;
      if ((id !== 'eslint' && id !== 'tsc') || seen.has(id))
        return panic(new TypeError(LANE_IDS_MESSAGE));
      seen.add(id);
      prepared.push({ id, run });
    }
    const results = await ctx.use(
      all(
        prepared.map(({ id, run }) =>
          op('runLane')(async (laneCtx) => ({
            id,
            outcome: await laneCtx.use(run(context)),
          })),
        ),
      ),
    );
    if (ctx.signal.aborted) return panic(ctx.signal.reason);
    return results;
  });

export const outcomeOf = (results: readonly LaneResult[], id: LaneId): LaneOutcome => {
  const found = results.find((result) => result.id === id);
  return found === undefined ? EMPTY_LANE : found.outcome;
};
