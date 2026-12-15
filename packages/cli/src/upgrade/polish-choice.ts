import type { HarnessName } from '../polish.ts';
import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { HARNESS_PROGRAM } from '../polish/launchers.ts';
import type { DetectEnv } from '../polish/launchers.ts';
import type { Ports } from '../ports.ts';
import type { UpgradeOptions } from '../upgrade.ts';

export interface PolishChoice {
  readonly options: Pick<UpgradeOptions, 'polish' | 'polishUnavailable'>;
  readonly line: string;
}

export const polishNotice = (name: HarnessName): string =>
  `better-effect upgrade: polish loop on: ${name} (${HARNESS_PROGRAM[name]}) runs headless after the deterministic pass and may edit source files`;

export const choosePolish: (
  choice: 'auto' | HarnessName,
  ports: Ports,
  env: DetectEnv,
) => Op<PolishChoice> = notImplemented;
