/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from './ports.ts';
import type { ProjectInfo, TsDiagnostic } from './types.ts';

/** Upper bound of repair rounds. */
export const MAX_REPAIR_ROUNDS = 5;

/** Outcome of the repair loop. */
export interface RepairResult {
  /** Rounds in which at least one fix was written. */
  readonly rounds: number;
  /** Files rewritten by the loop, relative to the project root. */
  readonly changedFiles: readonly string[];
  /** Diagnostics still present after the last round; empty means the project type-checks. */
  readonly remaining: readonly TsDiagnostic[];
  /** Sites rewritten with the catch-all `UnknownFailure` classifier after the rounds ran out. */
  readonly unknownFailureSites: readonly { readonly file: string; readonly line: number }[];
  /** 0 when clean, 3 (TYPE_ERRORS) when diagnostics remain. */
  readonly exitCode: 0 | 3;
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Parses `tsc --noEmit` output (`file(line,col): error TSnnnn: text`, continuation lines included). */
export function parseTscOutput(_text: string): readonly TsDiagnostic[] {
  return notImplemented();
}

/** Type-checks, widens declared failures and deps from the diagnostics, repeats up to `maxRounds`. */
export function repairLoop(
  _project: ProjectInfo,
  _ports: Ports,
  _options?: { readonly maxRounds?: number },
): Promise<RepairResult> {
  return notImplemented();
}
