import type { Gate, GateOptions } from '../src/index.ts';
import { gate } from '../src/index.ts';

declare const made: Gate;
declare const signal: AbortSignal;

export const assignClosed = (): void => {
  // @ts-expect-error -- [gate:12] [regression] `closed` is read-only
  made.closed = false;
};

// @ts-expect-error -- [gate:12] [regression] the old name `open` is no option
export const oldOption = (): Gate => gate({ open: true });

export const oldWait = async (): Promise<void> => {
  // @ts-expect-error -- [gate:12] [regression] `wait` takes an options object, not a signal
  await made.wait(signal);
};

// @ts-expect-error -- [gate:12] [regression] `startOpen` takes only a boolean
export const wrongStartOpen: GateOptions = { startOpen: 'yes' };
