import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

export const JSCPD_DIRS: readonly string[] = Object.freeze(['src', 'airlocks', 'policies']);

export const JSCPD_OUTPUT_DIR = '.be-jscpd';

export interface JscpdOutcome {
  readonly duplicates: readonly CheckFinding[];
  readonly unavailable: readonly CheckFinding[];
}

export const checkDuplicates: (project: ProjectInfo, ports: Ports) => Op<JscpdOutcome> =
  notImplemented;
