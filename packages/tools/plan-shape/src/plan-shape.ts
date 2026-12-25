import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Outcome, PlanSource } from '@better-effect/tools-plan-base-check';
import type { PlanProblem } from './parse.ts';

export const LINE_PREFIX = 'plan-shape:';
export const USAGE =
  'usage: plan-shape --guide <path> --block-guide <path> (--file <path> | --issue <n>) [--repo <owner/name>]';

export const checkPlan: (text: string) => readonly PlanProblem[] = notImplemented;
export const planShape: (args: readonly string[], source?: PlanSource) => Op<Outcome> =
  notImplemented;
