export interface StageViewsConfig {
  readonly perPass: number;
}

export const DEFAULT_STAGE_VIEWS: StageViewsConfig = Object.freeze({ perPass: 5 });
