export interface FinishTailConfig {
  readonly detach: boolean;
  readonly scratches?: boolean;
}

export const DEFAULT_FINISH_TAIL: FinishTailConfig = Object.freeze({ detach: false });
