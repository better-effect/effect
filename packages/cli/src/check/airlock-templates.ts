import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';
import type { MechanicalFixes } from './fix.ts';

export const checkAirlockTemplates: (
  project: ProjectInfo,
  ports: Ports,
) => Op<readonly CheckFinding[]> = notImplemented;

export const holdAirlocks: (fixes: MechanicalFixes) => {
  readonly fixes: MechanicalFixes;
  readonly lines: readonly string[];
} = notImplemented;
