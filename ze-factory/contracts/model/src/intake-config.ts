export interface IntakeConfig {
  readonly runnerTakes: boolean;
  readonly skipIdlePass: boolean;
  readonly blockersFirst: boolean;
}

export const DEFAULT_INTAKE: IntakeConfig = Object.freeze({
  runnerTakes: false,
  skipIdlePass: false,
  blockersFirst: false,
});
