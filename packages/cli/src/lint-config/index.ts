import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { LintConfigInput, LintConfigResult } from './types.ts';

export const applyLintConfig: (input: LintConfigInput, ports: Ports) => Op<LintConfigResult> =
  notImplemented;
