export interface FinishTailConfig {
  readonly detach: boolean;
}

export const DEFAULT_FINISH_TAIL: FinishTailConfig = Object.freeze({ detach: false });
