import type { CandidatePorts } from '@better-effect/zf-claims';
import type { WiringContext } from './loop-context.ts';

type DirectorConfig = WiringContext['plan']['config'];

export function walkPortsOf({
  claimWalk,
}: DirectorConfig): Pick<
  CandidatePorts,
  'warmWidth' | 'stopOnLimit' | 'listSlots' | 'writeWidth' | 'laneWaitMs' | 'shareNewWork'
> {
  const { warmWidth, stopOnLimit, listSlots, shareNewWork } = claimWalk ?? {};
  const { writeWidth = 0, laneWaitSeconds = 0 } = claimWalk ?? {};
  return {
    ...(warmWidth === undefined ? {} : { warmWidth }),
    stopOnLimit: stopOnLimit === true,
    listSlots: listSlots === true,
    writeWidth,
    laneWaitMs: laneWaitSeconds * 1000,
    shareNewWork: shareNewWork === true,
  };
}

export function flowPortsOf({
  flow,
  stall,
  stageViews,
  prLines,
}: DirectorConfig): Pick<CandidatePorts, 'flow' | 'stall' | 'stageViews' | 'prLines'> {
  return {
    ...(flow === undefined ? {} : { flow }),
    ...(stall === undefined ? {} : { stall }),
    ...(stageViews === undefined ? {} : { stageViews }),
    ...(prLines === undefined ? {} : { prLines }),
  };
}
