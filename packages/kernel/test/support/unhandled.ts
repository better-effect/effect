// Collects process-level unhandled rejections raised while a body runs (leak probe for abandoned promises).
// Test code only; frozen once committed.

/** Runs the body, lets queued macrotasks run, and returns every unhandled rejection seen meanwhile. */
export async function collectUnhandled(body: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const record = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', record);
  try {
    await body();
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  } finally {
    process.off('unhandledRejection', record);
  }
  return seen;
}

/** Reports whether a promise has settled yet, without changing how it settles. */
export function settledProbe<T>(pending: Promise<T>): { readonly isDone: () => boolean } {
  let done = false;
  void pending.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  return { isDone: () => done };
}
