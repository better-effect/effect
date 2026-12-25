export interface PrLinesConfig {
  readonly everyMinutes: number;
}

export const DEFAULT_PR_LINES: PrLinesConfig = Object.freeze({ everyMinutes: 0 });
