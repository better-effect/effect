export interface IntakeConfig {
  readonly runnerTakes: boolean;
  readonly skipIdlePass: boolean;
}

export const DEFAULT_INTAKE: IntakeConfig = Object.freeze({
  runnerTakes: false,
  skipIdlePass: false,
});
