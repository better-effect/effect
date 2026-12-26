import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Outcome, Sources } from './model.ts';

export const EXIT_PASS = 0;
export const EXIT_USAGE = 2;
export const USAGE =
  'usage: rule-findings --oxlint-config <path> --eslint-config <path> [--root <dir>] (--oxlint|--eslint) <rule>[=<JSON array>] ...';

export const run: (args: readonly string[], sources: Sources) => Op<Outcome> = notImplemented;
