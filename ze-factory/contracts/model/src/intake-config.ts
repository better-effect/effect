export interface IntakeConfig {
  readonly runnerTakes: boolean;
  readonly skipIdlePass: boolean;
  readonly batch?: number;
  readonly setsKinds?: boolean;
  readonly readsOnce?: boolean;
  readonly clearsEvents?: boolean;
}

export const DEFAULT_INTAKE: IntakeConfig = Object.freeze({
  runnerTakes: false,
  skipIdlePass: false,
});
