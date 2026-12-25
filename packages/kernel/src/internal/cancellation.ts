export interface Cancellation {
  readonly signal: AbortSignal;
  readonly abort: (reason?: unknown) => void;
}

export function cancellation(): Cancellation {
  const controller = new AbortController();
  return {
    signal: controller.signal,
    abort: (reason) => {
      controller.abort(reason);
    },
  };
}
