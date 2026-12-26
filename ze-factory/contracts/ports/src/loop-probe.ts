export interface LoopLag {
  readonly p50: number;
  readonly p99: number;
  readonly max: number;
  readonly use: number;
}
export interface LoopBlock {
  readonly from: number;
  readonly ms: number;
  readonly more: number;
}
export interface LoopProbeHooks {
  readonly everyMs: number;
  readonly onSample: (lag: LoopLag) => void;
  readonly onBlocked: (block: LoopBlock) => void;
}
export interface LoopProbe {
  readonly start: (hooks: LoopProbeHooks) => () => void;
}
