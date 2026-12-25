export interface CpuTargetConfig {
  readonly busyShare: number;
  readonly band: number;
  readonly everySeconds: number;
  readonly maxLanes?: number;
  readonly minFreeMemoryPercent: number;
  readonly eventEverySeconds: number;
}

export const DEFAULT_CPU_TARGET: CpuTargetConfig = Object.freeze({
  busyShare: 0.9,
  band: 0.05,
  everySeconds: 3,
  minFreeMemoryPercent: 10,
  eventEverySeconds: 60,
});

export interface CpuTimes {
  readonly busy: number;
  readonly total: number;
}
