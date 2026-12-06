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

export function runPlan(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- RED stub, GREEN of #296 implements it
  _options: UpgradeOptions,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- RED stub, GREEN of #296 implements it
  _ports: Ports,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- RED stub, GREEN of #296 implements it
  _format: 'text' | 'json',
): Promise<{ readonly exitCode: ExitCode; readonly text: string }> {
  throw new Error('not implemented');
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- RED stub, GREEN of #296 implements it
export function planFailureLine(_exitCode: ExitCode, _failure: string | undefined): string {
  throw new Error('not implemented');
}
