import { NamedError, notImplemented } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/core';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export const ALWAYS_IGNORED: readonly string[] = Object.freeze(['**/*.spec.ts', '**/*.d.ts']);
export const MODULE_STATE_RULE = 'local/no-module-state';
export const DEFAULT_ROOT = '.';
export const EXIT_REPORTED = 0;
export const EXIT_UNREADABLE = 2;
export const EXIT_DEFECT = 1;
export interface ModuleStateSettings {
  readonly plugin: string;
  readonly glob: string;
  readonly ignores: readonly string[];
}
export interface ModuleStateReportOptions extends ModuleStateSettings {
  readonly root: string;
  readonly fix?: boolean;
  readonly files?: readonly string[];
}
export interface ModuleStateFinding {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly messageId: string;
  readonly message: string;
}
export interface ModuleStateReport {
  readonly findings: readonly ModuleStateFinding[];
  readonly fixed: readonly string[];
}
export class ModuleStateReportError extends NamedError('ModuleStateReportError')<{
  readonly message: string;
}> {}
type ReportFailure = ModuleStateReportError | ScriptIoError;
export const moduleStateReport: (
  options: ModuleStateReportOptions,
) => Op<ModuleStateReport, ReportFailure> = notImplemented;
export const runModuleStateReport: (
  options: ModuleStateReportOptions,
) => Promise<Result<ModuleStateReport, ReportFailure>> = notImplemented;
export const formatModuleStateReport: (report: ModuleStateReport, glob: string) => string =
  notImplemented;
export const main: (argv: readonly string[]) => Promise<number> = notImplemented;
