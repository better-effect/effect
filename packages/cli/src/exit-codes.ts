export const ExitCode: {
  readonly OK: 0;
  readonly FINDINGS: 1;
  readonly USAGE: 2;
  readonly TYPE_ERRORS: 3;
  readonly TESTS_DIFFER: 4;
  readonly GATE: 5;
  readonly NOT_REPRODUCIBLE: 6;
  readonly INTERNAL: 7;
} = Object.freeze({
  OK: 0,
  FINDINGS: 1,
  USAGE: 2,
  TYPE_ERRORS: 3,
  TESTS_DIFFER: 4,
  GATE: 5,
  NOT_REPRODUCIBLE: 6,
  INTERNAL: 7,
});

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

/** When several outcomes apply, the first one in this list is the exit code. */
export const EXIT_PRIORITY: readonly ExitCode[] = Object.freeze<readonly ExitCode[]>([
  ExitCode.INTERNAL,
  ExitCode.USAGE,
  ExitCode.NOT_REPRODUCIBLE,
  ExitCode.TYPE_ERRORS,
  ExitCode.FINDINGS,
  ExitCode.TESTS_DIFFER,
  ExitCode.GATE,
  ExitCode.OK,
]);
