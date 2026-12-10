import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { ExitCode } from '../exit-codes.ts';
import type { UpgradeOptions } from '../upgrade.ts';

export const runPlan: (
  options: UpgradeOptions,
  ports: Ports,
  format: 'text' | 'json',
) => Promise<{ readonly exitCode: ExitCode; readonly text: string }> = notImplemented;

export const planFailureLine: (code: ExitCode, reason: string | undefined) => string =
  notImplemented;
