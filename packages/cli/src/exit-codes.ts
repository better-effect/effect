// Exit codes of the `better-effect` CLI (migration-automatic section 8.3).
export const ExitCode = {
  OK: 0,
  FINDINGS: 1,
  USAGE: 2,
  TYPE_ERRORS: 3,
  TESTS_DIFFER: 4,
  GATE: 5,
  NOT_REPRODUCIBLE: 6,
  INTERNAL: 7,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

/** When several outcomes apply, the first one in this list is the exit code. */
export const EXIT_PRIORITY: readonly ExitCode[] = [
  ExitCode.INTERNAL,
  ExitCode.USAGE,
  ExitCode.NOT_REPRODUCIBLE,
  ExitCode.TYPE_ERRORS,
  ExitCode.FINDINGS,
  ExitCode.TESTS_DIFFER,
  ExitCode.GATE,
  ExitCode.OK,
];
