export interface GateJudgeConfig {
  readonly exact: boolean;
}

export const DEFAULT_GATE_JUDGE: GateJudgeConfig = Object.freeze({ exact: false });
