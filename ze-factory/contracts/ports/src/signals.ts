export interface Signals {
  readonly sigint: number;
  readonly sigterm: number;
}
export interface SignalPort {
  counts: () => Signals;
  arrival: () => Promise<void>;
}
