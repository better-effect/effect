import type { Op } from '@better-effect/kernel';
import type { RuleFindingsError } from './errors.ts';

export type HostName = 'oxlint' | 'eslint';

export interface RuleRequest {
  readonly host: HostName;
  readonly id: string;
  readonly options: readonly unknown[];
}

export interface ProjectFile {
  readonly path: string;
  readonly text: string;
}

export interface HostCommand {
  readonly host: HostName;
  readonly root: string;
  readonly configFile: string;
  readonly configText: string;
  readonly paths: readonly string[];
}

export interface HostOutput {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface Finding {
  readonly rule: string;
  readonly file: string;
}

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export interface Sources {
  readonly readText: (file: string) => Op<string, RuleFindingsError>;
  readonly projectFiles: (root: string) => Op<readonly ProjectFile[], RuleFindingsError>;
  readonly runHost: (command: HostCommand) => Op<HostOutput, RuleFindingsError>;
}
