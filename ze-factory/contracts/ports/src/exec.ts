import type { Op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import type { Environment } from '@better-effect/zf-model/internal/model.ts';

export interface ExecInput {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Environment;
  readonly timeout: number;
  readonly stdin?: string;
  readonly logFile?: string;
  readonly abort?: { readonly aborted: boolean };
}
export interface ExecOutput {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}
export type Exec = (input: ExecInput) => Op<ExecOutput, ExecError>;
