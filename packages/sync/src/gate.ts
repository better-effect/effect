/** The options of `gate`. @see https://better-effect.dev/api/sync/GateOptions */
export interface GateOptions {
  readonly startOpen?: boolean;
}

/** The options of `Gate.wait`. @see https://better-effect.dev/api/sync/GateWaitOptions */
export interface GateWaitOptions {
  readonly signal?: AbortSignal;
}

/** A latch: waiters pass while it is open and wait while it is closed. @see https://better-effect.dev/api/sync/Gate */
export interface Gate {
  readonly open: () => void;
  readonly close: () => void;
  readonly pulse: () => void;
  readonly wait: (options?: GateWaitOptions) => Promise<void>;
  readonly closed: boolean;
}

/** The default options of `gate`. @see https://better-effect.dev/api/sync/GATE_DEFAULTS */
export const GATE_DEFAULTS: Readonly<Required<GateOptions>> = Object.freeze({ startOpen: false });

/** Makes a gate that is closed unless `startOpen` is true. @see https://better-effect.dev/api/sync/gate */
export function gate(options?: GateOptions): Gate {
  let closed = !(options?.startOpen ?? GATE_DEFAULTS.startOpen);
  let waiters = new Set<() => void>();

  function releaseAll(): void {
    const released = waiters;
    waiters = new Set();
    for (const release of released) release();
  }

  async function wait(waitOptions?: GateWaitOptions): Promise<void> {
    const signal = waitOptions?.signal;
    signal?.throwIfAborted();
    if (!closed) return;
    const { promise, resolve, reject } = Promise.withResolvers<undefined>();
    const onAbort = (): void => {
      // A dispatched `abort` event on a live signal is not an abort, so the listener stays.
      if (signal?.aborted !== true) return;
      signal.removeEventListener('abort', onAbort);
      waiters.delete(release);
      reject(signal.reason);
    };
    const release = (): void => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted === true) reject(signal.reason);
      else resolve(undefined);
    };
    waiters.add(release);
    signal?.addEventListener('abort', onAbort);
    await promise;
  }

  return Object.freeze({
    open: () => {
      closed = false;
      releaseAll();
    },
    close: () => {
      closed = true;
    },
    pulse: () => {
      releaseAll();
      closed = true;
    },
    wait,
    get closed() {
      return closed;
    },
  });
}
