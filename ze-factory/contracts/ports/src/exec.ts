import type { Op } from '@better-effect/kernel';
import type { ExecError, Environment } from '@better-effect/zf-model';

export interface ExecInput {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Environment;
  readonly ownEnv?: Environment;
  readonly timeout: number;
  readonly stdin?: string;
  readonly logFile?: string;
  readonly abort?: { readonly aborted: boolean };
  readonly heavy?: boolean;
  readonly gate?: string;
  readonly follows?: boolean;
  readonly prepares?: boolean;
  readonly hang?: { readonly checkMs: number };
}
export interface ExecOutput {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}
export type Exec = (input: ExecInput) => Op<ExecOutput, ExecError>;
