export interface ToolWorkerConfig {
  readonly most: number;
  readonly idleSeconds: number;
  readonly maxJobs: number;
  readonly maxMemoryMb: number;
}

export interface ToolStartsConfig {
  readonly directNx?: boolean;
  readonly directTargets?: boolean;
  readonly installFiles?: readonly string[];
  readonly nxFile?: string;
  readonly worker?: ToolWorkerConfig;
}

export const DEFAULT_TOOL_WORKER: ToolWorkerConfig = Object.freeze({
  most: 6,
  idleSeconds: 60,
  maxJobs: 20,
  maxMemoryMb: 700,
});
