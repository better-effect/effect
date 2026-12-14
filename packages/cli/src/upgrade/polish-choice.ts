import type { HarnessName } from '../polish.ts';
import { HARNESS_PROGRAM } from '../polish/launchers.ts';
import type { DetectEnv } from '../polish/launchers.ts';
import type { Ports } from '../ports.ts';
import type { UpgradeOptions } from '../upgrade.ts';
import { notImplemented } from '@better-effect/kernel';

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
) => Promise<PolishChoice> = notImplemented;
