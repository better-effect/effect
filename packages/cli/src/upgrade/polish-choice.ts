// eslint-disable-next-line import/no-extraneous-dependencies, node/no-unpublished-import -- RED stub, GREEN removes the import
import { notImplemented } from '@better-effect/kernel';
import type { HarnessName } from '../polish.ts';
import type { DetectEnv } from '../polish/launchers.ts';
import type { Ports } from '../ports.ts';
import type { UpgradeOptions } from '../upgrade.ts';

export interface PolishChoice {
  readonly options: Pick<UpgradeOptions, 'polish' | 'polishUnavailable'>;
  readonly line: string;
}

export const polishNotice: (name: HarnessName) => string = notImplemented;

export const choosePolish: (
  choice: 'auto' | HarnessName,
  ports: Ports,
  env: DetectEnv,
) => Promise<PolishChoice> = notImplemented;
