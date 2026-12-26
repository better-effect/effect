import type { SpanAttributes } from '@better-effect/zf-model';

export interface SpanRef {
  readonly traceID: string;
  readonly spanID: string;
}
export interface SpanSeed extends SpanRef {
  readonly name: string;
  readonly parentID: string | undefined;
  readonly from: number;
  readonly to: number;
  readonly attributes: SpanAttributes;
  readonly failed: boolean;
  readonly link: SpanRef | undefined;
}
export interface SpanSink {
  readonly add: (seed: SpanSeed) => void;
  readonly close: () => Promise<void>;
}
