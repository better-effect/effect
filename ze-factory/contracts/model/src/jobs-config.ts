export interface JobsConfig {
  readonly fromAnswer: boolean;
}

export const DEFAULT_JOBS: JobsConfig = Object.freeze({ fromAnswer: false });
