import { notImplemented } from '@better-effect/kernel';
import type { ExitCode } from '../exit-codes.ts';
import type { Ports } from '../ports.ts';
import type { SiteOutcome } from '../report.ts';
import type { UpgradeOptions } from '../upgrade.ts';

export interface PlanFile {
  readonly file: string;
  readonly change: 'changed' | 'added' | 'removed';
  readonly sites: number;
}

export interface PlanOutput {
  readonly files: readonly PlanFile[];
  readonly sites: {
    readonly total: number;
    readonly byOutcome: Readonly<Record<SiteOutcome, number>>;
  };
  readonly groups: Readonly<Record<string, number>>;
  readonly packages: {
    readonly added: readonly {
      readonly name: string;
      readonly version: string;
      readonly dev: boolean;
    }[];
    readonly removed: readonly { readonly name: string; readonly version: string }[];
  };
  readonly generated: {
    readonly airlocks: readonly string[];
    readonly helpers: readonly string[];
  };
  readonly notes: readonly string[];
}

export const runPlan: (
  options: UpgradeOptions,
  ports: Ports,
  format: 'text' | 'json',
) => Promise<{ readonly exitCode: ExitCode; readonly text: string }> = notImplemented;

export const planFailureLine: (exitCode: ExitCode, failure: string | undefined) => string =
  notImplemented;
