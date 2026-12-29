import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { CheckFinding, CheckPreset, ProjectInfo } from '../types.ts';

export const DEFAULT_LANE_TIMEOUT = 300_000;

export const LANE_IDS_MESSAGE = 'runLanes needs lanes with known ids, each id once';

export type LaneId = 'eslint' | 'tsc';

export interface LaneContext {
  readonly project: ProjectInfo;
  readonly ports: Ports;
  readonly presets: readonly CheckPreset[];
  readonly airlockFolder: string | undefined;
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
  run: notImplemented,
});

export const runLanes: (
  lanes: readonly CheckLane[],
  context: LaneContext,
) => Op<readonly LaneResult[]> = notImplemented;

export const outcomeOf: (results: readonly LaneResult[], id: LaneId) => LaneOutcome =
  notImplemented;
