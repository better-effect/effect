export interface DetachedJobsConfig {
  readonly enabled: boolean;
}

export const DEFAULT_DETACHED_JOBS: DetachedJobsConfig = Object.freeze({ enabled: false });
