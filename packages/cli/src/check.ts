/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from './ports.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from './types.ts';

/** Options of `be check`. */
export interface CheckOptions {
  /** Treat lockfile findings (CK-03) as errors. */
  readonly strict: boolean;
  /** Print the findings as one JSON array. */
  readonly json: boolean;
}

/** Result of reading the arguments of `be check`. */
export type ParsedCheckArgs =
  | { readonly ok: true; readonly options: CheckOptions }
  | { readonly ok: false; readonly message: string };

/** What the command prints and returns. */
export interface CheckCommandOutcome {
  /** 0 clean, 1 findings, 2 usage error, 7 internal error. */
  readonly exitCode: 0 | 1 | 2 | 7;
  /** Lines for stdout (findings and summary) or the error text. */
  readonly lines: readonly string[];
}

/** Suffix of the temporary probe file written beside an airlock for CK-06 (`airlocks/x.ts` gives `airlocks/x.be-probe.ts`). */
export const PROBE_SUFFIX = '.be-probe.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Runs CK-01 to CK-06 on a project; resolves with the findings (never throws for findings). */
export function check(
  _project: ProjectInfo,
  _options: CheckOptions,
  _ports: Ports,
): Promise<CheckResult> {
  return notImplemented();
}

/** Formats one finding as `<file>[:<line>]: <rule>: <message>`. */
export function formatFinding(_finding: CheckFinding): string {
  return notImplemented();
}

/** Reads `--strict` and `--json`; any other argument is a usage error. */
export function parseCheckArgs(_args: readonly string[]): ParsedCheckArgs {
  return notImplemented();
}

/** The whole command: parse arguments, run `check`, print, map to an exit code (exceptions become 7). */
export function runCheckCommand(
  _args: readonly string[],
  _project: ProjectInfo,
  _ports: Ports,
): Promise<CheckCommandOutcome> {
  return notImplemented();
}
